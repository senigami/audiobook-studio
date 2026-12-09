"""Request-origin and Host checks shared by the Studio API and the TTS Server.

Pure functions only: nothing here reads settings or starts anything at import.
"""
import ipaddress
import socket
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


def host_allowed(host_header: str, extra_hosts: Iterable[str] = ()) -> bool:
    """True when the Host header names this machine, loopback, or any IP literal.

    A name without a dot or ending in ``.local`` is a LAN name, which a
    rebinding attacker cannot register, so it passes too.
    """
    hostname = request_hostname(host_header)
    if not hostname:
        return False
    if hostname in _LOCAL_HOSTNAMES:
        return True
    try:
        ipaddress.ip_address(hostname)
        return True
    except ValueError:
        pass
    if "." not in hostname or hostname.endswith(".local"):
        return True
    machine = socket.gethostname().lower()
    if hostname == machine:
        return True
    return hostname in {str(h).strip().lower() for h in extra_hosts}


def origin_matches_host(origin: str, host_header: str) -> bool:
    try:
        return urlparse(origin).netloc.lower() == host_header.strip().lower()
    except ValueError:
        return False


def cross_site_write(method: str, origin: Optional[str], sec_fetch_site: str, host_header: str) -> bool:
    """True for a browser write that did not come from the server's own origin."""
    if method not in MUTATING_METHODS:
        return False
    if sec_fetch_site.lower() == "cross-site":
        return True
    return origin is not None and not origin_matches_host(origin, host_header)
