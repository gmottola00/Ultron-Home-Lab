"""The cluster page in one call: every app with its pods, and what each of them uses.

Kubernetes says what runs, ArgoCD which namespaces are the lab's own apps, and
Prometheus how much memory and processor each pod takes. Any of the three can be
missing: the page then shows less, and says what did not answer.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any

from fastapi import APIRouter

from jarvis.api.fetch import attempt
from jarvis.api.routers.status import app_health, current_pods, needs_look, own_apps, settling, workload_of
from jarvis.core.console import NodeDetail, PodDetail
from jarvis.core.types import ClusterView, Machine, SpineApp, SpinePod
from jarvis.exceptions import ConfigurationError
from jarvis.tools import argocd, k8s, prometheus
from jarvis.tools.k8s.quantity import parse_cpu, parse_memory

router = APIRouter(prefix="/api/cluster", tags=["cluster"])

#: The ``max`` drops a container scraped twice; the filter drops the pause container and the pod's own total.
_REAL = '{container!="", image!=""}'
_POD_MEMORY = (
    f"sum by (namespace, pod) (max by (namespace, pod, container) (container_memory_working_set_bytes{_REAL}))"
)
_POD_CPU = (
    "sum by (namespace, pod) (max by (namespace, pod, container) "
    f"(rate(container_cpu_usage_seconds_total{_REAL}[5m])))"
)
_MEMORY_USED = "sum(node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes)"
_CPU_USED = 'sum(rate(node_cpu_seconds_total{mode!="idle"}[5m]))'

Usage = dict[tuple[str, str], float]


async def _usage() -> tuple[Usage, Usage, float | None, float | None] | None:
    """Bytes of memory and cores of CPU per pod, then for the machine. None without Prometheus."""
    try:
        client = prometheus.provider.get()
    except ConfigurationError:
        return None
    memory, cpu, memory_used, cpu_used = await asyncio.gather(
        *(client.query(q) for q in (_POD_MEMORY, _POD_CPU, _MEMORY_USED, _CPU_USED))
    )

    def by_pod(rows: list[dict[str, Any]]) -> Usage:
        return {(r["metric"].get("namespace", ""), r["metric"].get("pod", "")): float(r["value"][1]) for r in rows}

    def total(rows: list[dict[str, Any]]) -> float | None:
        return float(rows[0]["value"][1]) if rows else None

    return by_pod(memory), by_pod(cpu), total(memory_used), total(cpu_used)


def _part(pod: PodDetail) -> str:
    """``tickup-web-8c9d7f6b5-zx8vn`` in ``tickup`` is its ``web``."""
    name = workload_of(pod) or pod.name
    return name.removeprefix(f"{pod.namespace}-") or name


def _not_ready_since(pod: PodDetail) -> datetime | None:
    ready = next((c for c in pod.conditions if c.type == "Ready" and c.status != "True"), None)
    return (ready.at if ready else None) or pod.created_at


def _spine(
    namespace: str, name: str, pods: list[PodDetail], memory: Usage, cpu: Usage, *, argo: str, platform: bool
) -> SpineApp:
    parts = []
    for pod in pods:
        key = (pod.namespace, pod.name)
        state = "ok" if not needs_look(pod) else "starting" if settling(pod) else "bad"
        parts.append(
            SpinePod.model_validate(
                {
                    "name": pod.name,
                    "part": _part(pod),
                    "state": state,
                    "reason": "" if state == "ok" else pod.reason or pod.phase,
                    "restarts": pod.restarts,
                    "memory_bytes": round(memory[key]) if key in memory else None,
                    "cpu_milli": round(cpu[key] * 1000) if key in cpu else None,
                }
            )
        )
    # Trouble first, then the largest.
    parts.sort(key=lambda p: (p.state != "bad", -(p.memory_bytes or 0), p.name))
    since = [at for p in pods if needs_look(p) and not settling(p) and (at := _not_ready_since(p))]
    health = app_health(name, namespace, pods, argo)
    return SpineApp(**health.model_dump(), platform=platform, since=min(since, default=None), parts=parts)


def _machine(nodes: list[NodeDetail], memory_used: float | None, cpu_used: float | None) -> Machine:
    return Machine(
        name=nodes[0].name if len(nodes) == 1 else "",
        nodes=len(nodes),
        ready=sum(1 for n in nodes if n.ready),
        memory_bytes=sum(parse_memory(n.capacity.get("memory")) for n in nodes),
        memory_used_bytes=None if memory_used is None else round(memory_used),
        cpu_milli=sum(parse_cpu(n.capacity.get("cpu")) for n in nodes),
        cpu_used_milli=None if cpu_used is None else round(cpu_used * 1000),
    )


@router.get("", response_model=ClusterView)
async def cluster() -> ClusterView:
    """Every namespace with something in it: the lab's own apps, then what they stand on."""
    errors: dict[str, str] = {}
    kube = k8s.provider.get()
    pods, argo, usage = await asyncio.gather(
        attempt("pods", lambda: kube.pod_details("all"), errors),
        attempt("argocd", lambda: argocd.provider.get().list_apps(), errors),
        attempt("prometheus", _usage, errors),
    )
    nodes = await attempt("nodes", lambda: kube.node_details(pods=pods or []), errors) or []
    memory, cpu, memory_used, cpu_used = usage or ({}, {}, None, None)

    current = current_pods(pods or [])
    by_namespace: dict[str, list[PodDetail]] = {}
    for pod in current:
        by_namespace.setdefault(pod.namespace, []).append(pod)
    mine = own_apps(argo or [])
    if pods is None:
        # Without the pods every app would look like it runs nothing.
        return ClusterView(machine=_machine(nodes, memory_used, cpu_used), errors=errors)

    apps = [
        _spine(ns, a.name, by_namespace.get(ns, []), memory, cpu, argo=a.health, platform=False)
        for ns, a in mine.items()
    ]
    # With ArgoCD down nobody knows which are the apps, so they all stay in one list.
    apps += [
        _spine(ns, ns, found, memory, cpu, argo="Healthy", platform=argo is not None)
        for ns, found in sorted(by_namespace.items())
        if ns not in mine
    ]
    return ClusterView(apps=apps, machine=_machine(nodes, memory_used, cpu_used), measured=bool(memory), errors=errors)
