#!/usr/bin/env bash
# Regression suite for the pre-push hook. Run it from the repo root:
#
#     bash tools/git-hooks/test-pre-push.sh
#
# Why this exists. Three separate defects shipped in that hook, all the same shape:
# a command failed, its failure printed nothing, and nothing is exactly what a clean
# result prints, so a gate that never ran reported a pass. Reasoning about shell exit
# statuses did not catch any of the three; running the paths caught all three. Every
# case below is a defect that actually happened or a path adjacent to one.
#
# Add a case here whenever a new way to skip a gate is found. Never delete one.
set -uo pipefail

HOOK="${HOOK:-tools/git-hooks/pre-push}"
LOCAL="$(git rev-parse HEAD)"
PREV="$(git rev-parse HEAD~2 2>/dev/null || git rev-parse HEAD)"
ZERO="0000000000000000000000000000000000000000"
UNKNOWN="deadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
PASS=0; FAIL=0

# check <name> <expected-exit> <expected-substring-or-empty> <stdin>
check() {
    local name="$1" want_rc="$2" want_txt="$3" input="$4" out rc
    out="$(printf '%s' "$input" | bash "$HOOK" 2>&1)"; rc=$?
    local ok=1
    [ "$rc" -eq "$want_rc" ] || ok=0
    if [ -n "$want_txt" ]; then case "$out" in *"$want_txt"*) ;; *) ok=0 ;; esac; fi
    if [ "$ok" -eq 1 ]; then
        echo "  pass  $name"; PASS=$((PASS+1))
    else
        echo "  FAIL  $name (exit $rc, wanted $want_rc; wanted text: '$want_txt')"
        echo "$out" | sed 's/^/          /'
        FAIL=$((FAIL+1))
    fi
}

echo "pre-push regression suite"

# The three that actually shipped broken.
check "unknown remote sha blocks instead of reporting a clean pass" \
      1 "NO gate ran" "refs/heads/x $LOCAL refs/heads/x $UNKNOWN
"
check "a malformed remote sha blocks too (second shape of diff failure)" \
      1 "NO gate ran" "refs/heads/x $LOCAL refs/heads/x not-a-valid-sha
"
check "a push of refs from stdin is gated (not the current branch's upstream)" \
      0 "pushed ref(s)" "refs/heads/x $LOCAL refs/heads/x $PREV
"
check "the tracked-links gate runs and reports" \
      0 "tracked links resolve" "refs/heads/x $LOCAL refs/heads/x $ZERO
"

# Paths adjacent to those, each able to skip every gate if wrong.
check "new branch gates against origin/studio-2.0" \
      0 "Pre-push gates" "refs/heads/x $LOCAL refs/heads/x $ZERO
"
check "deletion-only push exits early and does NOT fall back to the working tree" \
      0 "Only branch deletion" "refs/heads/x $ZERO refs/heads/x $LOCAL
"
check "a deletion alongside a real ref still gates the real one" \
      0 "Pre-push gates" "refs/heads/a $ZERO refs/heads/a $LOCAL
refs/heads/b $LOCAL refs/heads/b $PREV
"
check "multiple pushed refs are all gated" \
      0 "2 pushed ref(s)" "refs/heads/a $LOCAL refs/heads/a $PREV
refs/heads/b $LOCAL refs/heads/b $ZERO
"
check "hand invocation with no stdin labels itself a fallback" \
      0 "invoked by hand" ""

# The inverted default: reaching the end having run nothing must FAIL, not pass.
check "a normal gated run reports how many gates actually ran" \
      0 "gate(s) passed" "refs/heads/x $LOCAL refs/heads/x $PREV
"

# The gate must distinguish "no matches" from "the search itself failed".
# Extract and eval the REAL function out of the hook rather than reimplementing it here.
# A copy of the logic would pass while the shipped hook was broken, which is the same
# class of false pass this whole file exists to catch.
echo "  ---- tracked-links gate, exit-status handling (real function, extracted)"
eval "$(sed -n '/^gate_tracked_links() {/,/^}/p' "$HOOK")"
if ! declare -f gate_tracked_links >/dev/null; then
    echo "  FAIL  could not extract gate_tracked_links from $HOOK (did it get renamed?)"
    FAIL=$((FAIL+1))
else
    gate_tracked_links >/dev/null 2>&1
    if [ $? -eq 0 ]; then echo "  pass  the real gate comes back clean on this tree"; PASS=$((PASS+1))
    else echo "  FAIL  the real gate reports tracked links into the local layer"; FAIL=$((FAIL+1)); fi

    # THE SAME function, driven with a search git grep cannot compile. Must fail, not pass.
    gate_tracked_links '[' >/dev/null 2>&1
    if [ $? -ne 0 ]; then echo "  pass  a search that cannot run is a failure, not a clean sweep"; PASS=$((PASS+1))
    else echo "  FAIL  a broken search reported a clean pass"; FAIL=$((FAIL+1)); fi

    # Asserting the gate returns 0 on a clean tree proves nothing on its own: swap the
    # default pattern for one that can never match and that assertion stays green while
    # the gate is dead. So seed a real violation and require the DEFAULT pattern to catch it.
    PROBE="__gate-probe-$$.md"
    printf 'See [the log](.claude/decisions/INDEX.md).\n' > "$PROBE"
    git add -- "$PROBE" 2>/dev/null
    gate_tracked_links >/dev/null 2>&1
    probe_rc=$?
    git rm --cached --quiet -- "$PROBE" 2>/dev/null; rm -f "$PROBE"
    if [ "$probe_rc" -ne 0 ]; then echo "  pass  the DEFAULT pattern catches a real tracked link into .claude/"; PASS=$((PASS+1))
    else echo "  FAIL  a seeded violation went undetected: the default pattern is dead"; FAIL=$((FAIL+1)); fi
fi

# The plan-status gate (#197): same two failure shapes. A ref git cannot resolve must fail,
# and a seeded evidence-free tick must be caught by the REAL patterns. The probe commit is
# built with a throwaway index and never moves a branch, so the tree and HEAD are untouched.
echo "  ---- plan-status gate (real function, extracted)"
eval "$(sed -n '/^gate_plan_status() {/,/^}/p' "$HOOK")"
if ! declare -f gate_plan_status >/dev/null; then
    echo "  FAIL  could not extract gate_plan_status from $HOOK (did it get renamed?)"
    FAIL=$((FAIL+1))
else
    gate_plan_status "$UNKNOWN...$UNKNOWN" >/dev/null 2>&1
    if [ $? -ne 0 ]; then echo "  pass  a ref git cannot resolve is a failure, not a clean sweep"; PASS=$((PASS+1))
    else echo "  FAIL  the plan-status gate passed on a ref git cannot resolve"; FAIL=$((FAIL+1)); fi

    PROBE_INDEX="$(mktemp "${TMPDIR:-/tmp}/plan-probe-index.XXXXXX")"
    PROBE_BLOB="$(printf '# probe\n\n- [x] seeded tick with nothing behind it\n' | git hash-object -w --stdin)"
    PROBE_COMMIT=""
    if GIT_INDEX_FILE="$PROBE_INDEX" git read-tree HEAD \
        && GIT_INDEX_FILE="$PROBE_INDEX" git update-index --add --cacheinfo "100644,$PROBE_BLOB,design-docs/plans/__gate-probe.md" \
        && PROBE_TREE="$(GIT_INDEX_FILE="$PROBE_INDEX" git write-tree)"; then
        # Identity through env on this one command: CI runners have no user.name, and a
        # config write here would land in the real repo's config.
        PROBE_COMMIT="$(GIT_AUTHOR_NAME=probe GIT_AUTHOR_EMAIL=probe@invalid \
            GIT_COMMITTER_NAME=probe GIT_COMMITTER_EMAIL=probe@invalid \
            git commit-tree "$PROBE_TREE" -p HEAD -m "plan-status gate probe")"
    fi
    rm -f "$PROBE_INDEX"
    if [ -z "$PROBE_COMMIT" ]; then
        echo "  FAIL  could not build the plan-status probe commit"; FAIL=$((FAIL+1))
    else
        gate_plan_status "HEAD...$PROBE_COMMIT" >/dev/null 2>&1
        if [ $? -ne 0 ]; then echo "  pass  the DEFAULT patterns catch a seeded evidence-free tick"; PASS=$((PASS+1))
        else echo "  FAIL  a seeded evidence-free tick went undetected"; FAIL=$((FAIL+1)); fi
    fi
fi

echo ""
if [ "$FAIL" -gt 0 ]; then echo "$FAIL failed, $PASS passed"; exit 1; fi
echo "all $PASS passed"
