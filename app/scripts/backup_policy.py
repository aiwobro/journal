"""Scheduling decisions and read-only retention estimates. No pruning operations."""
from datetime import datetime, timezone
import shutil

import continuity as c
import recovery as r
from recovery import require

DAY = 24*c.HOUR
WARNING = 10*1024**3


def schedule(ready, pending, now):
    latest = ready[-1] if ready else None
    require(now > max(int(latest or 0), int(pending[-1]) if pending else 0), 'clock')
    age = now-int(latest) if latest else None
    failures = [int(s) for s in pending if (not latest or s > latest)]
    recent = [s for s in failures if now-s < c.INTERVAL]
    retry = failures[-1]+c.HOUR//2 if failures else 0
    if len(recent) >= 3:
        retry = max(retry, recent[-3]+c.INTERVAL)
    due = age is None or age >= c.INTERVAL or bool(failures)
    return dict(stamp=latest, age_seconds=age//10**9 if latest else None, due=due,
                overdue=age is None or age >= 7*c.HOUR, failures=len(failures),
                retry_after_seconds=max(0, (retry-now+10**9-1)//10**9))


def retained(ready, now):
    # Newest per UTC calendar bucket. Preserve the newest point even after a long outage.
    keep = set(ready[-1:])
    seen = set()
    today = datetime.fromtimestamp(now//10**9, timezone.utc).date()
    for stamp in reversed(ready):
        date = datetime.fromtimestamp(int(stamp)//10**9, timezone.utc).date()
        days = (today-date).days
        weeks = (days+date.weekday()-today.weekday())//7
        months = (today.year-date.year)*12+today.month-date.month
        if now-int(stamp) <= 7*DAY:
            keep.add(stamp)
        for unit, age, limit in [('day', days, 30), ('week', weeks, 8), ('month', months, 6)]:
            if age < limit and (unit, age) not in seen:
                keep.add(stamp)
                seen.add((unit, age))
    return keep


def report(archive, ready, pending, key, now):
    keep = retained(ready, now)
    needed = set(keep)
    sizes = {}
    full = incremental = restore = 0
    points = archive/'points'
    completed = set(ready)
    for stamp in ready+pending:
        folder = points/(('ready-' if stamp in completed else 'pending-')+stamp)
        size = folder.stat().st_blocks*512
        for path in folder.iterdir():
            r.regular(path)
            size += path.lstat().st_blocks*512
        sizes[stamp] = size

    def dependencies(index):
        for length, _, origin, number in index['files'].values():
            require(origin in completed, 'missing dependency')
            path = points/('ready-'+origin)/str(number)
            expected = c.vault.HEADER + length + c.vault.TAG*max(1, (length+r.CHUNK-1)//r.CHUNK)
            require(r.regular(path)[1] == expected, 'missing dependency')
            needed.add(origin)

    for stamp in sorted(keep):
        index, _ = c.load_index(points/('ready-'+stamp), stamp, key)
        if stamp == ready[-1]:
            # A delta can have replaced *every* asset. Still protect the independent baseline.
            baseline = index['full']
            require(baseline in completed, 'missing dependency')
            needed.add(baseline)
            if baseline not in keep:
                base, _ = c.load_index(points/('ready-'+baseline), baseline, key)
                require(base['full'] == baseline, 'missing dependency')
                dependencies(base)
        dependencies(index)
        restore = c.restore_size(index)
        full = restore + c.vault.TAG*(len(index['files'])+restore//r.CHUNK) + 8192
        if index['full'] != stamp and now-int(stamp) <= 7*DAY:
            incremental = max(incremental, sizes[stamp])
    # Scenario, not a reservation: one full and 27 recent peak deltas, no pruning.
    forecast = full+27*(incremental or full)
    free = shutil.disk_usage(archive).free
    growth = sum(size for s, size in sizes.items() if now-int(s) <= 7*DAY)
    return dict(retained_points=len(keep), dependency_generations=sorted(needed-keep),
                retained_bytes=sum(sizes[s] for s in needed), allocated_bytes=sum(sizes.values()),
                pending_bytes=sum(sizes[s] for s in pending), added_7d_bytes=growth,
                forecast_7d_bytes=forecast or None, forecast_low=free <= r.RESERVE+restore+forecast,
                free_bytes=free, low_space=free <= max(WARNING, r.RESERVE+restore+full))
