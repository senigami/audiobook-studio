"""Request-origin and Host checks shared by the Studio API and the TTS Server.

Pure functions only: nothing here reads settings or starts anything at import.
"""
import html
import ipaddress
import os
import socket
from functools import lru_cache
from typing import Iterable, Optional
from urllib.parse import urlparse

MUTATING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
_LOCAL_HOSTNAMES = frozenset({"localhost", "127.0.0.1", "::1"})


def request_hostname(host_header: str) -> str:
    """Lower-cased hostname from a Host header, without port or IPv6 brackets."""
    try:
        return (urlparse(f"//{host_header}").hostname or "").lower()
    except ValueError:
        return ""


@lru_cache(maxsize=1)
def _own_hostnames() -> frozenset:
    """This machine's short name, its .local name and its fully qualified name."""
    full = socket.gethostname().lower()
    short = full.split(".")[0]
    return frozenset({full, short, f"{short}.local", socket.getfqdn().lower()})


def _env_allowed_hosts() -> list:
    return [h.strip().lower() for h in os.environ.get("AUDIOBOOK_STUDIO_ALLOWED_HOSTS", "").split(",") if h.strip()]


def host_allowed(host_header: str, extra_hosts: Iterable[str] = ()) -> bool:
    """True when the Host header names loopback, an IP literal, or this machine.

    Any other name could be pointed at this machine by whoever controls its DNS
    answer (a public rebinding name, or a LAN peer answering mDNS or LLMNR for a
    dotless or ``.local`` name), so it must be listed in ``allowed_hosts`` or the
    ``AUDIOBOOK_STUDIO_ALLOWED_HOSTS`` environment list.
    """
    hostname = request_hostname(host_header)
    if not hostname:
        return False
    if hostname in _LOCAL_HOSTNAMES or hostname.endswith(".localhost"):
        return True  # browsers resolve .localhost names to loopback
    try:
        ipaddress.ip_address(hostname)
        return True
    except ValueError:
        pass
    if hostname in _own_hostnames():
        return True
    listed = {str(h).strip().lower() for h in extra_hosts} | set(_env_allowed_hosts())
    return hostname in listed


def refused_host_page(host_header: str) -> str:
    """A small page for a browser navigation whose Host was refused."""
    shown = html.escape(request_hostname(host_header) or host_header or "(none)")
    return (
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>Host not allowed</title></head>"
        "<body style=\"font-family:sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem\">"
        f"<h1>Studio does not recognize the host name {shown}</h1>"
        "<p>Open Studio by IP address (for example http://192.168.1.20:8123), or add this name "
        "to the allowed hosts.</p>"
        "<p>On the computer running Studio, save the setting <code>allowed_hosts</code> with "
        "<code>POST /api/settings</code> and a JSON body such as "
        f"<code>{{\"allowed_hosts\": [\"{shown}\"]}}</code>, or start Studio with "
        f"<code>AUDIOBOOK_STUDIO_ALLOWED_HOSTS={shown}</code>.</p>"
        "</body></html>"
    )


def origin_matches_host(origin: str, host_header: str) -> bool:
    try:
        return urlparse(origin).netloc.lower() == host_header.strip().lower()
    except ValueError:
        return False


def cross_site_write(method: str, origin: Optional[str], sec_fetch_site: str, host_header: str) -> bool:
    """True for a browser write that did not come from the server's own origin."""
    if method not in MUTATING_METHODS:
        return False
    fetch_site = sec_fetch_site.lower()
    if fetch_site == "cross-site":
        return True
    if fetch_site == "same-origin":
        return False  # browser-set; covers a proxy that rewrites Host
    return origin is not None and not origin_matches_host(origin, host_header)


# "testclient" is Starlette's TestClient address. ::ffff:127.0.0.1 is how a
# dual-stack bind reports a local IPv4 connection.
_LOOPBACK_CLIENTS = frozenset({"127.0.0.1", "localhost", "::1", "::ffff:127.0.0.1", "testclient"})


def is_loopback_client(host: str) -> bool:
    """True when the request came from the machine running Studio."""
    return host in _LOOPBACK_CLIENTS
