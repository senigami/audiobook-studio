"""§4A progress-contract math kernel for the progress service.

Split out of ``ProgressService`` (LF-6, simplification/04_large_file_splits.md),
the second half after ``emit_gate.py``. Mixed into ``ProgressService`` via
``EnrichMixin``; the code moved verbatim, so ``self._lock`` and every ring,
cache and tracker dict stay ``ProgressService`` instance attributes set in its
``__init__``. No behavior change, no lock-ordering change. ``enrich()`` is
called by ``ProgressService`` itself, ``app/api/ws.py`` and the queue snapshot
handler; they keep calling it on the service instance.
"""

from __future__ import annotations

from .eta import (
    EtaSampleRing,
    N_MATURE,
    apply_eta_ceiling,
    compute_eta_confidence,
    crossfade_eta,
    decay_segment_eta,
)


def _resolve_pool_cap(engine_id: str) -> int:
    """Resolve the declared concurrency cap for a `BracketedEtaTracker` pool.

    W-PAR task 013 (bracketed-ETA wiring): mirrors the manifest-max +
    live-settings resolution `ClaimingSynthesisTask`-style callers already use
    for admission (`app.orchestration.scheduler.cap_default.resolve_live_effective_cap`),
    so the ETA bracket's `global_cap`/`effective_cps` model reflects the SAME
    cap the scheduler actually enforces — not a re-derived or guessed value.

    Falls back to ``1`` (single-stream, conservative) when the engine id is
    empty or its manifest cannot be read — matches the project's no-fabrication
    principle: an unresolvable cap must never inflate the optimistic bracket.
    """
    if not engine_id:
        return 1
    try:
        import json  # noqa: PLC0415

        from app.orchestration.scheduler.cap_default import resolve_live_effective_cap  # noqa: PLC0415
        from app.tts_server.plugin_loader import (  # noqa: PLC0415
            get_manifest_max_concurrent_workers,
            get_plugin_dir,
        )

        plugin_dir = get_plugin_dir(engine_id)
        manifest_path = plugin_dir / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.is_file() else {}
        manifest_max = get_manifest_max_concurrent_workers(manifest)
        return resolve_live_effective_cap(engine_id, manifest_max)
    except Exception:
        return 1


class EnrichMixin:
    """The §4A ``enrich()`` kernel and its per-segment baseline-confidence helper."""

    def _segment_baseline_confidence(
        self, segment_id: str, engine_id: str, *, sample: bool
    ) -> float:
        """Return c_base for a segment — its baseline's historical maturity (§4A.10).

        Computed once per segment from the engine's recorded render-sample count
        (``min(n / N_MATURE, 1)``) and cached for the segment's lifetime so the
        decay weight is FIXED across the segment (the ``(1 - progress)`` term
        carries all intended time-variation).  A freshly-verified engine has ~1
        sample → c_base ≈ 0.2, rising toward 1.0 as real renders accumulate.

        The COUNT query runs at most once per segment (cached); never per frame.
        On the snapshot path (``sample=False``) the value is computed read-only
        and not cached, mirroring the ring handling.
        """
        with self._lock:
            cached = self._segment_base_conf.get(segment_id)
        if cached is not None:
            return cached
        n = 0
        try:
            from app.db.performance import engine_sample_count  # noqa: PLC0415
            n = engine_sample_count(str(engine_id or ""))
        except Exception:
            n = 0
        c_base = min(max(n, 0) / float(N_MATURE), 1.0)
        if sample:
            with self._lock:
                self._segment_base_conf[segment_id] = c_base
        return c_base

    def _segment_baseline_seconds_per_char(
        self, segment_id: str, engine_id: str, *, sample: bool
    ) -> float | None:
        """Return the segment baseline's measured speed (§4A.10), or ``None``.

        Uses the engine's recorded render samples when no speed is stored in
        settings: normal renders write only samples. Looked up once per segment
        and kept, ``None`` included, so the baseline can't move mid-segment and
        the history query never runs per frame.
        """
        with self._lock:
            if segment_id in self._segment_base_spc:
                return self._segment_base_spc[segment_id]
        from app.db.state_performance import seconds_per_char  # noqa: PLC0415
        from app.orchestration.scheduler.eta import get_calibrated_model_params  # noqa: PLC0415
        from app.tts_server.performance_settings import (  # noqa: PLC0415
            engine_model_render_history,
            resolve_engine_settings_model,
        )

        spc = seconds_per_char(engine_id)
        if spc is None and engine_id:
            params = get_calibrated_model_params(
                engine_model_render_history(engine_id, resolve_engine_settings_model(engine_id))
            )
            spc = 1.0 / params[0] if params and params[0] > 0 else None
        if sample:
            with self._lock:
                self._segment_base_spc[segment_id] = spc
        return spc

    def enrich(self, job_id: str, payload: dict, *, sample: bool = True) -> dict:
        """Apply §4A progress-contract math to an in-progress payload dict.

        Mutates and returns *payload* with the contract-correct values for
        ``progress``, ``grouped_progress``, ``eta_seconds``, ``eta_basis``,
        ``estimated_end_at``, ``eta_updated_at``, and ``eta_confidence``.

        Args:
            job_id: Stable job identifier — used for per-job ETA ring/floor state.
            payload: Mutable dict that must already contain at minimum ``status``
                and optionally ``progress``, ``eta_seconds``, ``grouped_progress``,
                ``eta_confidence``, ``eta_updated_at``, and ``updated_at``.
            sample: When ``True`` (live path), a velocity sample is pushed into the
                per-job ETA ring and ``_eta_last_sample_time`` is stamped.  Exactly
                one push per call — no double-push.  When ``False`` (snapshot /
                hydration path), all ETA values are computed from the current ring
                state WITHOUT mutating it or the monotonic floor.

        Returns:
            The enriched *payload* dict (same object, mutated in place).

        Future home of ``crossfade_eta`` / ``apply_eta_ceiling`` wiring (§4A.8 /
        §4A.4).  Those helpers are imported but not yet activated here.
        """
        status = str(payload.get("status", ""))
        # FIX 6: "error" is not a real job status; drop it so this set matches
        # apply_eta_ceiling / the event builders ({"done","failed","cancelled"}).
        is_terminal = status in {"done", "failed", "cancelled"}
        now = float(payload.get("updated_at") or self.wall_clock())

        # --- §4A terminal clearing -------------------------------------------
        if is_terminal:
            payload["eta_seconds"] = None
            payload["eta_updated_at"] = None
            # Explicitly clear the load-window flag: frontend overlay merges keep
            # the last present value, so a terminal frame that merely OMITS
            # `indeterminate` leaves a stale `true` from the load window behind.
            payload["indeterminate"] = False

        # --- §4A progress rounding + clamp ------------------------------------
        raw_progress = payload.get("progress")
        normalized_progress: float | None = None
        if raw_progress is not None:
            normalized_progress = round(max(0.0, min(float(raw_progress), 1.0)), 2)
            payload["progress"] = normalized_progress

        # --- §2.5 server-side monotonic floor (running → running) --------------
        # Both producers funnel through this kernel, but they compute progress
        # independently (orchestrator marker math vs the plugin SDK's own
        # update_job_fields). A late plugin frame can carry a lower progress than
        # the orchestrator already published (observed live: 0.91 after 0.99 just
        # before done), which forces a visible backward correction on every bar.
        # Clamp running-frame progress to the previous running frame's floor.
        # Scope is deliberately narrow: only running→running (requeue/recovery
        # transitions through queued/preparing keep their explicit reset paths).
        if status == "running" and normalized_progress is not None:
            with self._lock:
                _prev_for_floor = self._last_payload_by_job.get(job_id)
            if _prev_for_floor is not None and str(_prev_for_floor.get("status", "")) == "running":
                _prev_progress = _prev_for_floor.get("progress")
                if isinstance(_prev_progress, (int, float)) and normalized_progress < float(_prev_progress):
                    normalized_progress = float(_prev_progress)
                    payload["progress"] = normalized_progress

        # --- §4A eta_updated_at dedupe ----------------------------------------
        eta_seconds = payload.get("eta_seconds")
        eta_updated_at = payload.get("eta_updated_at")
        resolved_eta_updated_at: float | None = None
        if eta_seconds is not None and not is_terminal:
            resolved_eta_updated_at = eta_updated_at if eta_updated_at is not None else now
            # D7 leaf-lock: _last_payload_by_job R-M-W — no state_jobs call inside.
            with self._lock:
                previous = self._last_payload_by_job.get(job_id)
            if previous is not None:
                prev_eta = previous.get("eta_seconds")
                prev_progress = previous.get("progress")
                if prev_eta == eta_seconds and prev_progress == normalized_progress:
                    resolved_eta_updated_at = previous.get("eta_updated_at") or previous.get("updated_at") or now

        # --- §4A ETA field assembly + §4A.8 crossfade ----------------------------
        # eta_observed: the raw incoming estimate (from orchestrator timing math)
        eta_observed: float | None = float(eta_seconds) if eta_seconds is not None else None

        # --- §4A.2 numeric confidence + ETA ring sampling ---------------------
        # --- §4A.5 cold-start fix: pass n_samples to compute_eta_confidence ------
        # --- Task 006-A: per-segment EtaSampleRing + seg_confidence --------------
        eta_confidence = payload.get("eta_confidence")
        now_wall = self.wall_clock()

        # Extract segment fields from payload for ring sampling.
        active_segment_id = payload.get("active_segment_id")
        active_segment_progress_raw = payload.get("active_segment_progress")
        active_segment_eta_raw = payload.get("active_segment_eta_seconds")
        active_seg_p: float | None = (
            float(active_segment_progress_raw)
            if active_segment_progress_raw is not None
            else None
        )
        active_seg_eta: float | None = (
            float(active_segment_eta_raw)
            if active_segment_eta_raw is not None
            else None
        )

        # W-PAR task 013: resolve this segment's declared pool cap OUTSIDE the
        # leaf lock (D7) — `_resolve_pool_cap` reads live settings via
        # `app.db.state.get_settings()`, which must never be called while
        # holding `self._lock`. Check-then-set below (inside the lock) avoids
        # a duplicate resolve on a race; harmless even if it does race, since
        # the cap rarely changes mid-render.
        _bracket_segment_is_new = False
        if sample and active_segment_id is not None:
            with self._lock:
                _bracket_segment_is_new = active_segment_id not in self._segment_start_wall
        _bracket_pool_key: str | None = None
        _bracket_pool_cap: int | None = None
        if _bracket_segment_is_new:
            _bracket_pool_key = str(payload.get("engine_id") or payload.get("engine") or "default")
            _bracket_pool_cap = _resolve_pool_cap(_bracket_pool_key)

        # D7 leaf-lock: _eta_rings + _segment_eta_rings + _eta_last_sample_time R-M-W.
        # No state_jobs call inside this block.
        # FIX 2: ring_velocity is captured INSIDE the lock so no other thread can
        # push() to the deque between the lock release and the crossfade read.
        # FIX 3 (setdefault): when sample=False (snapshot/hydration path) we must
        # NOT create a new empty ring via setdefault — use .get() and treat absence
        # as zero samples to avoid permanent leaky entries for unseen job_ids.
        ring_velocity: float | None = None  # captured inside the lock (FIX 2)
        with self._lock:
            if (
                sample
                and active_segment_id is not None
                and active_segment_id not in self._segment_start_wall
            ):
                # W-PAR task 013: stamp this segment's start wall-time (used to
                # compute wall_seconds for BracketedEtaTracker.record_completion
                # at segment end) and cache its resolved pool cap.
                self._segment_start_wall[active_segment_id] = now_wall
                if _bracket_pool_key is not None and _bracket_pool_cap is not None:
                    self._bracket_pool_caps.setdefault(job_id, {}).setdefault(
                        _bracket_pool_key, _bracket_pool_cap
                    )

            if sample:
                ring = self._eta_rings.setdefault(job_id, EtaSampleRing())
            else:
                ring = self._eta_rings.get(job_id)

            if isinstance(eta_confidence, float):
                # Caller pre-computed the numeric confidence — pass through.
                # Still need ring_velocity for §4A.8 crossfade below (FIX 2).
                # §4A.4 (1.8.4): recency-weighted — see EtaSampleRing.weighted_mean.
                ring_velocity = ring.weighted_mean() if ring is not None else None
            else:
                if ring is None:
                    ring = EtaSampleRing()  # ephemeral, not stored — sample=False path
                if (
                    sample
                    and normalized_progress is not None
                    and normalized_progress > 0
                    and eta_observed is not None
                    and eta_observed > 0
                    and not is_terminal
                ):
                    # velocity proxy: progress / elapsed_est (one push per enrich call)
                    # elapsed_est = eta * progress / (1 - progress)
                    elapsed_est = max(
                        0.0,
                        (eta_observed * normalized_progress) / max(1.0 - normalized_progress, 1e-6),
                    )
                    if elapsed_est > 0:
                        velocity_sample = normalized_progress / elapsed_est
                        ring.push(velocity_sample)
                    self._eta_last_sample_time[job_id] = now_wall

                last_sample_time = self._eta_last_sample_time.get(job_id)
                age_ms = (now_wall - last_sample_time) * 1000.0 if last_sample_time is not None else 0.0

                p = float(normalized_progress) if normalized_progress is not None else 0.0
                n_chapter_samples = len(ring)
                if is_terminal or p >= 1.0:
                    numeric_conf = 1.0
                else:
                    # §4A.5 cold-start fix: pass n_samples so low-data frames get low confidence.
                    numeric_conf = compute_eta_confidence(
                        progress=p,
                        age_ms=age_ms,
                        cv=ring.cv(),
                        n_samples=n_chapter_samples,
                    )
                payload["eta_confidence"] = numeric_conf
                # FIX 2: capture ring velocity while still holding the lock.
                # §4A.4 (1.8.4): recency-weighted — see EtaSampleRing.weighted_mean.
                ring_velocity = ring.weighted_mean()

            # --- Task 006-A: per-segment EtaSampleRing sampling (inside same lock) ---
            seg_confidence: float | None = None
            if (
                active_segment_id is not None
                and active_seg_p is not None
                and active_seg_eta is not None
                and not is_terminal
            ):
                # FIX 3: only setdefault when sample=True; snapshot path uses .get().
                if sample:
                    seg_ring = self._segment_eta_rings.setdefault(active_segment_id, EtaSampleRing())
                    # Track which segments belong to this job for cleanup on requeue.
                    self._job_segment_ids.setdefault(job_id, set()).add(active_segment_id)
                else:
                    seg_ring = self._segment_eta_rings.get(active_segment_id)

                if seg_ring is not None:
                    if sample and active_seg_p > 0 and active_seg_eta > 0:
                        # Segment velocity proxy: seg_progress / seg_elapsed_est
                        seg_elapsed_est = max(
                            0.0,
                            (active_seg_eta * active_seg_p) / max(1.0 - active_seg_p, 1e-6),
                        )
                        if seg_elapsed_est > 0:
                            seg_velocity = active_seg_p / seg_elapsed_est
                            seg_ring.push(seg_velocity)

                    n_seg_samples = len(seg_ring)
                    seg_confidence = compute_eta_confidence(
                        progress=active_seg_p,
                        age_ms=0.0,  # segment frames are always considered fresh
                        cv=seg_ring.cv(),
                        n_samples=n_seg_samples,
                    )
                else:
                    # No prior ring for this segment — treat as zero-sample cold-start.
                    seg_confidence = compute_eta_confidence(
                        progress=active_seg_p,
                        age_ms=0.0,
                        cv=0.0,
                        n_samples=0,
                    )

        # Task 006-A: surface the per-segment confidence so the SEGMENT frame
        # carries its OWN confidence (resets per segment_id) instead of the
        # chapter-level eta_confidence, which legitimately rises across the whole
        # chapter.  publish() reads this for the segment-progress builders.
        if seg_confidence is not None:
            payload["active_segment_eta_confidence"] = seg_confidence

        # §4A.10: segment ETA decay-handoff.  The raw per-segment ETA
        # (active_segment_eta_seconds) is a noisy early extrapolation that makes
        # the segment progress bar surge then stall.  Blend it with a grounded
        # baseline (seg_chars × seconds_per_char) so the stable baseline leads
        # early — scaled by its own historical confidence (c_base) and decaying
        # with progress — and the live estimate takes over as the per-segment ring
        # matures (c_obs).  Only the EMITTED segment ETA is adjusted; the §4A.3
        # chapter composition below still reads the raw local active_seg_eta, so
        # the chapter ETA path is unchanged.
        if (
            not is_terminal
            and active_segment_id is not None
            and active_seg_p is not None
            and active_seg_p < 0.999
        ):
            active_w = payload.get("active_render_group_weight")
            engine_id_seg = payload.get("engine_id") or payload.get("engine")
            seg_total_baseline: float | None = None
            if active_w is not None and float(active_w) > 0:
                try:
                    _spc_seg = self._segment_baseline_seconds_per_char(
                        active_segment_id, str(engine_id_seg or ""), sample=sample
                    )
                    if _spc_seg is not None and _spc_seg > 0:
                        seg_total_baseline = float(active_w) * _spc_seg
                except Exception:
                    seg_total_baseline = None
            if seg_total_baseline is not None:
                c_base_seg = self._segment_baseline_confidence(
                    active_segment_id, str(engine_id_seg or ""), sample=sample
                )
                decayed_seg_eta = decay_segment_eta(
                    progress=active_seg_p,
                    seg_eta_observed=active_seg_eta,
                    seg_total_baseline=seg_total_baseline,
                    base_confidence=c_base_seg,
                )
                if decayed_seg_eta is not None:
                    payload["active_segment_eta_seconds"] = int(round(decayed_seg_eta))

        # §4A.8 ETA crossfade: blend calculated (cold-start baseline) with observed.
        if is_terminal:
            payload["eta_seconds"] = None
            payload["eta_basis"] = None
            payload["estimated_end_at"] = None
            payload["eta_updated_at"] = None
        else:
            p = float(normalized_progress) if normalized_progress is not None else 0.0

            # §2.6 / I10 (amended 1.8.0 — positive ETA always wins): queued still
            # never carries a determinate ETA (no synthesis clock), but a REAL
            # incoming observed ETA on a *preparing* frame survives — the
            # pre-factored cold-load ETA (reason_code=pre_load_eta) and the
            # LOADING_MODEL reconcile publish during the load window are honest
            # observed inputs the queue bar must render as a countdown.  The
            # calculated input stays running-gated below.
            if status not in {"running", "preparing"}:
                eta_observed = None

            # Compute eta_calculated from character count + engine baseline.
            # char_count is threaded in by the publish path; enrich never reads script_text.
            # Gated on status=="running" (I10): no calculated ETA pre-synthesis.
            eta_calculated: float | None = None
            char_count = payload.get("char_count")
            if status == "running" and isinstance(char_count, int) and char_count > 0 and p < 0.999:
                engine_id = payload.get("engine_id") or payload.get("engine")
                engine_id_str = str(engine_id) if engine_id else ""
                try:
                    from app.db.state_performance import seconds_per_char as _spc  # noqa: PLC0415
                    # No fabricated fallback rate: seconds_per_char returns None when the
                    # engine has no recorded throughput, so eta_calculated stays None and
                    # the crossfade relies on the real observed ETA instead of a made-up one.
                    spc = _spc(engine_id_str)
                    if spc is not None and spc > 0:
                        remaining_chars = char_count * (1.0 - p)
                        eta_calculated = remaining_chars * spc
                except Exception:
                    pass

            # ring_velocity is already captured inside self._lock above (FIX 2).
            # §4A.8 crossfade calculated → observed over [P_LO, P_HI].
            blended_eta = crossfade_eta(
                progress=p,
                eta_calculated=eta_calculated,
                eta_observed=eta_observed,
                velocity=ring_velocity,
            )

            # §4A.4 mechanical ceiling.
            bounded_eta = apply_eta_ceiling(
                eta_seconds=blended_eta,
                progress=p,
                velocity=ring_velocity,
                status=status,
            )

            # --- Task 006-B: §4A.3 share-weighted segment→chapter composition --------
            # When a segment reports its own ETA with high confidence and covers the
            # dominant remaining share, the chapter ETA must be pulled toward it.
            # Per §4A.3 (spec verbatim):
            #   share        = active_render_group_weight / remaining_total
            #   w_seg        = seg_confidence * share
            #   eta_display  = w_seg * seg_eta + (1 - w_seg) * chapter_eta_excluding_active
            #   conf_display = max(chapter_confidence, seg_confidence * share)
            #
            # chapter_eta_excluding_active is the ETA for the remaining work OUTSIDE
            # the active segment: (remaining_w - active_w) / remaining_w * bounded_eta.
            # When share=1 (active segment IS all remaining work), this is 0 — the
            # residual vanishes and eta_display → w_seg * seg_eta, so a mature
            # high-confidence segment fully dominates the chapter ETA display.
            if (
                seg_confidence is not None
                and active_seg_eta is not None
                and bounded_eta is not None
                and not is_terminal
            ):
                total_w = payload.get("total_render_weight")
                completed_w = payload.get("completed_render_weight")
                active_w = payload.get("active_render_group_weight")
                if (
                    total_w is not None
                    and completed_w is not None
                    and active_w is not None
                ):
                    # §4A.3 share is the active segment's share of the TRUE remaining
                    # work = its own *remaining* weight + the not-yet-started segments'
                    # weight. The naive `active_w / (total − completed)` is wrong on two
                    # counts at a segment boundary: (1) `completed_weight` lags until
                    # SEGMENT_SAVED, so a finishing segment is still counted as "remaining"
                    # at full weight; (2) a finishing segment's own remaining work is ~0.
                    # Together those made a finishing NON-LAST segment (whose ETA → 0)
                    # dominate the composition and collapse the chapter ETA toward 0 —
                    # discounting the not-yet-started segments (the "stuck at 100% before
                    # the last segment renders" bug). Using true-remaining keeps the
                    # §4A.3 intent intact: when the active segment IS all remaining work
                    # (not_started = 0), share → 1 and a confident segment still fully
                    # dominates; when later segments remain, a finishing segment's share
                    # → 0 and the chapter ETA holds the whole-remaining estimate.
                    _asp = active_seg_p if active_seg_p is not None else 0.0
                    _asp = min(max(float(_asp), 0.0), 1.0)
                    active_remaining_w = max(float(active_w) * (1.0 - _asp), 0.0)
                    not_started_w = max(float(total_w) - float(completed_w) - float(active_w), 0.0)
                    true_remaining_w = active_remaining_w + not_started_w
                    if true_remaining_w > 0:
                        share = min(active_remaining_w / true_remaining_w, 1.0)
                        w_seg = seg_confidence * share
                        # §4A.3: trust-weighted blend — w_seg is the trust placed in
                        # the active-segment ETA; (1-w_seg) falls back to the whole-chapter
                        # observed baseline.  Coefficients always sum to 1.0.
                        #   seg_confidence=1, share=1 → composed = seg_eta (full trust)
                        #   seg_confidence=0 or share=0 → composed = bounded_eta (no trust)
                        composed_eta = w_seg * active_seg_eta + (1.0 - w_seg) * float(bounded_eta)
                        # Re-apply ceiling to the composed value.
                        composed_eta_bounded = apply_eta_ceiling(
                            eta_seconds=composed_eta,
                            progress=p,
                            velocity=ring_velocity,
                            status=status,
                        )
                        if composed_eta_bounded is not None:
                            bounded_eta = composed_eta_bounded
                        # conf_display = max(chapter_confidence, seg_confidence * share)
                        chapter_conf = payload.get("eta_confidence")
                        if isinstance(chapter_conf, float) and not (is_terminal or p >= 1.0):
                            conf_display = max(chapter_conf, seg_confidence * share)
                            payload["eta_confidence"] = conf_display

            # --- §4A.2 monotone chapter-confidence floor (running → running) ----
            # Owner design (2026-07-02): the chapter-level confidence is ONE steady
            # estimation→live ramp across the whole chapter. The per-frame variance
            # term (ring cv) and segment-boundary eta whipsaws made the emitted
            # value bounce (0.63→0.33→0.20 observed live, job-47213119). Floor it
            # at the previous running frame's value; queued/requeue and terminal
            # paths keep their resets. Per-segment confidence (B12: resets per
            # segment_id) is deliberately NOT floored.
            if status == "running":
                _conf_now = payload.get("eta_confidence")
                if isinstance(_conf_now, float):
                    with self._lock:
                        _prev_conf_payload = self._last_payload_by_job.get(job_id)
                    if (
                        _prev_conf_payload is not None
                        and str(_prev_conf_payload.get("status", "")) == "running"
                    ):
                        _prev_conf = _prev_conf_payload.get("eta_confidence")
                        if isinstance(_prev_conf, (int, float)) and _conf_now < float(_prev_conf):
                            payload["eta_confidence"] = float(_prev_conf)

            if bounded_eta is not None:
                sanitized_eta = max(0, round(bounded_eta))
                # Determine eta_basis: "calculated" when no observed input, else "remaining_from_update"
                eta_basis = "calculated" if eta_observed is None else "remaining_from_update"
                payload["eta_seconds"] = sanitized_eta
                payload["eta_basis"] = eta_basis
                payload["estimated_end_at"] = now + float(sanitized_eta)
                # eta_updated_at deduplication
                if resolved_eta_updated_at is not None:
                    payload["eta_updated_at"] = resolved_eta_updated_at
                else:
                    # D7 leaf-lock: _last_payload_by_job read — no state_jobs call inside.
                    with self._lock:
                        previous_payload = self._last_payload_by_job.get(job_id)
                    if previous_payload is not None:
                        prev_eta = previous_payload.get("eta_seconds")
                        prev_progress_val = previous_payload.get("progress")
                        if prev_eta == sanitized_eta and prev_progress_val == normalized_progress:
                            payload["eta_updated_at"] = (
                                previous_payload.get("eta_updated_at")
                                or previous_payload.get("updated_at")
                                or now
                            )
                        else:
                            payload["eta_updated_at"] = now
                    else:
                        payload["eta_updated_at"] = now
            else:
                # Both calculated and observed unavailable (or suppressed
                # pre-running, I10) — clear ALL determinate ETA fields so no
                # stale value survives onto a queued/preparing frame.
                payload["eta_seconds"] = None
                payload["eta_basis"] = None
                payload["estimated_end_at"] = None
                payload["eta_updated_at"] = None

        # --- §4A.7 / item-5: grouped_progress terminal clamp -----------------
        # Terminal status MUST reach grouped_progress=1.0.  The 0.90 stitching-room
        # cap from _get_grouped_progress is appropriate mid-render; at terminal or
        # progress≥0.999 we force 1.0.
        raw_gp = payload.get("grouped_progress")
        if raw_gp is not None:
            gp = float(raw_gp)
            if is_terminal or (normalized_progress is not None and normalized_progress >= 0.999):
                gp = 1.0  # terminal grouped→1.0 fix (verified bug: status:done, grouped_progress:0.9)
            payload["grouped_progress"] = round(max(0.0, min(gp, 1.0)), 2)

        return payload
