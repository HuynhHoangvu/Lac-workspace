#!/usr/bin/env python3
"""Explicit-state model checking of LAC's concurrency-sensitive invariants (stdlib only).

Each model lists the atomic steps a database performs for one request. The checker explores EVERY
interleaving of the clients' steps (exhaustive within the stated bounds) and tests the invariant
in the final state. Every property is checked on two models:
  OLD = the implementation before the fix (check, then write, as separate steps)
  NEW = the current implementation (the check lives inside the single atomic write)
A property is PROVED for the bound when no interleaving violates it; otherwise the first
counterexample trace is printed. This proves properties of the MODEL, up to the bound. That the
code matches the model is what tests/approval_test.go, rooms_test.go and twofa_test.go check.

Run:  python -I scripts/verify_invariants.py
"""
import itertools
import sys


def interleavings(procs):
    """Yield every ordering of all steps that keeps each process's own order."""
    idx = [len(p) for p in procs]
    def rec(pos, trace):
        if all(pos[i] == idx[i] for i in range(len(procs))):
            yield list(trace)
            return
        for i in range(len(procs)):
            if pos[i] < idx[i]:
                pos[i] += 1
                trace.append((i, pos[i] - 1))
                yield from rec(pos, trace)
                trace.pop()
                pos[i] -= 1
    yield from rec([0] * len(procs), [])


def check(name, procs_for, init, invariant, bound_note):
    total = bad = 0
    first = None
    for procs in procs_for():
        for order in interleavings([p["steps"] for p in procs]):
            st = init()
            local = [dict() for _ in procs]
            for (pi, si) in order:
                procs[pi]["steps"][si](st, local[pi])
            total += 1
            ok, why = invariant(st, local, procs)
            if not ok:
                bad += 1
                if first is None:
                    first = (order, why, [p["name"] for p in procs])
    verdict = "PROVED " if bad == 0 else "FAILED "
    print(f"  {verdict}{name}: {total} interleavings, {bad} violating  [{bound_note}]")
    if first:
        order, why, names = first
        print("     counterexample:", " ; ".join(f"{names[i]}.step{s}" for i, s in order))
        print("     why:", why)
    return bad == 0


# ── 1. Approval: a request is decided exactly once ─────────────────────────────────────────
def approval_model(atomic):
    def procs_for():
        for actions in itertools.product(["approve", "reject", "cancel"], repeat=2):
            procs = []
            for n, act in enumerate(actions):
                target = {"approve": "approved", "reject": "rejected", "cancel": "cancelled"}[act]
                if atomic:  # UPDATE ... WHERE status='pending'  (one step: guard + write)
                    def step(st, loc, target=target):
                        if st["status"] == "pending":
                            st["status"] = target
                            st["writes"] += 1
                            loc["ok"] = target
                    procs.append({"name": f"{act}#{n}", "steps": [step]})
                else:  # read status, then write unconditionally
                    def read(st, loc):
                        loc["saw"] = st["status"]
                    def write(st, loc, target=target):
                        if loc["saw"] == "pending":
                            st["status"] = target
                            st["writes"] += 1
                            loc["ok"] = target
                    procs.append({"name": f"{act}#{n}", "steps": [read, write]})
            yield procs
    return procs_for


def approval_inv(st, local, procs):
    winners = [l["ok"] for l in local if "ok" in l]
    if len(winners) > 1:
        return False, f"{len(winners)} callers were told success ({winners}) but only one decision can stand; final={st['status']}"
    if st["writes"] > 1:
        return False, "status written more than once"
    if winners and st["status"] != winners[0]:
        return False, f"caller told {winners[0]} but stored {st['status']}"
    return True, ""


# ── 2. Room booking: confirmed bookings never overlap ─────────────────────────────────────
GRID = [(0, 1), (0, 2), (1, 2), (1, 3), (2, 3), (0, 3)]


def overlap(a, b):
    return a[0] < b[1] and b[0] < a[1]


def room_model(atomic):
    def procs_for():
        for slots in itertools.product(GRID, repeat=3):
            procs = []
            for n, slot in enumerate(slots):
                if atomic:  # INSERT ... with EXCLUDE USING gist: conflict check and insert are one step
                    def step(st, loc, slot=slot):
                        if not any(overlap(slot, b) for b in st["booked"]):
                            st["booked"].append(slot)
                    procs.append({"name": f"book{slot}#{n}", "steps": [step]})
                else:  # SELECT count(*) of overlaps, then INSERT
                    def chk(st, loc, slot=slot):
                        loc["free"] = not any(overlap(slot, b) for b in st["booked"])
                    def ins(st, loc, slot=slot):
                        if loc["free"]:
                            st["booked"].append(slot)
                    procs.append({"name": f"book{slot}#{n}", "steps": [chk, ins]})
            yield procs
    return procs_for


def room_inv(st, local, procs):
    b = st["booked"]
    for i in range(len(b)):
        for j in range(i + 1, len(b)):
            if overlap(b[i], b[j]):
                return False, f"bookings {b[i]} and {b[j]} overlap"
    return True, ""


# ── 3. TOTP: a code (30 s step) is accepted at most once ─────────────────────────────────
def totp_model(atomic):
    def procs_for():
        for steps in itertools.product([9, 10, 11], repeat=2):  # steps within the +-1 window of t=10
            procs = []
            for n, step_no in enumerate(steps):
                if atomic:  # UPDATE user_totp SET last_step=$s WHERE last_step < $s
                    def s(st, loc, step_no=step_no):
                        if st["last"] < step_no:
                            st["last"] = step_no
                            st["accepted"].append(step_no)
                    procs.append({"name": f"login(code@{step_no})#{n}", "steps": [s]})
                else:  # SELECT last_step; verify; then UPDATE
                    def r(st, loc):
                        loc["last"] = st["last"]
                    def w(st, loc, step_no=step_no):
                        if loc["last"] < step_no:
                            st["last"] = step_no
                            st["accepted"].append(step_no)
                    procs.append({"name": f"login(code@{step_no})#{n}", "steps": [r, w]})
            yield procs
    return procs_for


def totp_inv(st, local, procs):
    a = st["accepted"]
    if len(a) != len(set(a)):
        return False, f"step accepted twice: {a} (replay)"
    if a != sorted(a):
        return False, f"accepted steps not increasing: {a}"
    return True, ""



# -- 3b. Attendance: a user's records alternate in/out ---------------------------------------
def attendance_model(atomic):
    def procs_for():
        for kinds in itertools.product(["in", "out"], repeat=3):  # 3 concurrent taps
            procs = []
            for n, kind in enumerate(kinds):
                def accept(st, kind=kind, last=None):
                    last = st["log"][-1] if st["log"] else "out"
                    ok = (kind == "in" and last != "in") or (kind == "out" and last == "in")
                    return ok
                if atomic:  # advisory lock + read + insert inside one transaction: one step
                    def step(st, loc, kind=kind):
                        if accept(st, kind):
                            st["log"].append(kind)
                    procs.append({"name": f"tap-{kind}#{n}", "steps": [step]})
                else:  # read the last record, later insert (separate statements)
                    def rd(st, loc, kind=kind):
                        loc["ok"] = accept(st, kind)
                    def wr(st, loc, kind=kind):
                        if loc["ok"]:
                            st["log"].append(kind)
                    procs.append({"name": f"tap-{kind}#{n}", "steps": [rd, wr]})
            yield procs
    return procs_for


def attendance_inv(st, local, procs):
    log = st["log"]
    for a, b in zip(log, log[1:]):
        if a == b:
            return False, f"two consecutive '{a}' records: {log}"
    if log and log[0] == "out":
        return False, f"first record is 'out': {log}"
    return True, ""


# -- 3c. Forms: at most one response per user when allow_multiple is false -------------------
def forms_model(atomic):
    def procs_for():
        for n_clients in (2, 3):
            procs = []
            for n in range(n_clients):
                if atomic:  # per-(form,user) advisory lock around count + insert
                    def step(st, loc):
                        if st["count"] == 0:
                            st["count"] += 1
                    procs.append({"name": f"submit#{n}", "steps": [step]})
                else:  # count(*) then INSERT
                    def rd(st, loc):
                        loc["c"] = st["count"]
                    def wr(st, loc):
                        if loc["c"] == 0:
                            st["count"] += 1
                    procs.append({"name": f"submit#{n}", "steps": [rd, wr]})
            yield procs
    return procs_for


def forms_inv(st, local, procs):
    return (st["count"] <= 1, f"{st['count']} responses stored for one user")

# ── 4/5/6. Lifecycles: reachability analysis over the transition relation ─────────────────
def reach(initial, trans):
    seen, todo = {initial}, [initial]
    while todo:
        s = todo.pop()
        for t in trans.get(s, []):
            if t not in seen:
                seen.add(t)
                todo.append(t)
    return seen


def lifecycles():
    ok = True
    print("\n[4] Shipment lifecycle (logistics AddEvent: any status, except once 'delivered')")
    S = ["pending_pickup", "in_transit", "out_for_delivery", "delivered", "incident"]
    trans = {s: ([t for t in S] if s != "delivered" else []) for s in S}  # implemented rule
    absorbing = [s for s in S if not trans[s]]
    print("  PROVED  'delivered' is absorbing (no outgoing transition):", absorbing == ["delivered"])
    ok &= absorbing == ["delivered"]
    back = [(a, b) for a in ["out_for_delivery", "in_transit"] for b in ["pending_pickup"] if b in trans[a]]
    print(f"  FOUND   spec gap: backward moves are allowed, e.g. {back[0][0]} -> {back[0][1]}  (no monotonic-progress rule)")
    print("  FOUND   spec gap: 'incident' is reachable from 'delivered'? ", "incident" in trans["delivered"], "(blocked)")

    print("\n[5] Incident lifecycle (approve needs admin; resolve needs approved)")
    T = {"pending_approval": ["approved"], "approved": ["resolved"], "resolved": []}
    r = reach("pending_approval", T)
    path_ok = all(t != "resolved" or "approved" in [x for x in r] for t in r)
    # every path to resolved passes through approved because it is the only predecessor
    pred = [s for s, ts in T.items() if "resolved" in ts]
    print("  PROVED  'resolved' is reachable only via 'approved':", pred == ["approved"] and path_ok)
    ok &= pred == ["approved"]

    print("\n[6] Billing order lifecycle (pending_payment -> cancelled | paid)")
    T = {"pending_payment": ["cancelled"], "cancelled": [], "paid": []}  # code has no transition into 'paid'
    r = reach("pending_payment", T)
    print("  PROVED  'paid' is unreachable in the implementation:", "paid" not in r)
    print("  FOUND   functional gap: because 'paid' is unreachable, buying seats never raises seats_purchased")
    return ok


def main():
    allok = True
    print("[1] Approval decided exactly once (2 concurrent actors, all action pairs)")
    print(" OLD model (read-then-write):")
    approval_old = check("single decision", approval_model(False), lambda: {"status": "pending", "writes": 0}, approval_inv, "2 clients x 3 actions")
    print(" NEW model (atomic guarded update):")
    allok &= check("single decision", approval_model(True), lambda: {"status": "pending", "writes": 0}, approval_inv, "2 clients x 3 actions")

    print("\n[2] Room bookings never overlap (3 concurrent clients, 6 slots each)")
    print(" OLD model (check-then-insert):")
    room_old = check("no overlap", room_model(False), lambda: {"booked": []}, room_inv, "3 clients x 6 slots")
    print(" NEW model (exclusion constraint):")
    allok &= check("no overlap", room_model(True), lambda: {"booked": []}, room_inv, "3 clients x 6 slots")

    print("\n[3] 2FA code accepted at most once (2 concurrent logins, steps t-1..t+1)")
    print(" naive model (read last_step, then write):")
    totp_old = check("no replay", totp_model(False), lambda: {"last": 0, "accepted": []}, totp_inv, "2 logins x 3 steps")
    print(" NEW model (conditional update WHERE last_step < step):")
    allok &= check("no replay", totp_model(True), lambda: {"last": 0, "accepted": []}, totp_inv, "2 logins x 3 steps")

    print("\n[3b] Attendance records alternate in/out (3 concurrent taps by one user)")
    print(" OLD model (read last record, then insert):")
    att_old = check("alternation", attendance_model(False), lambda: {"log": []}, attendance_inv, "3 taps x in/out")
    print(" NEW model (per-user advisory lock):")
    allok &= check("alternation", attendance_model(True), lambda: {"log": []}, attendance_inv, "3 taps x in/out")

    print("\n[3c] Forms: one response per user when allow_multiple=false (2-3 concurrent submits)")
    print(" OLD model (count, then insert):")
    forms_old = check("single response", forms_model(False), lambda: {"count": 0}, forms_inv, "2-3 submits")
    print(" NEW model (per-form-user advisory lock):")
    allok &= check("single response", forms_model(True), lambda: {"count": 0}, forms_inv, "2-3 submits")

    allok &= lifecycles()
    # The old/naive models must FAIL: otherwise the model is too weak to see the bug it claims to fix.
    sane = (not approval_old) and (not room_old) and (not totp_old) and (not att_old) and (not forms_old)
    print("\nModel sanity (old versions must violate):", "OK" if sane else "BROKEN MODEL")
    print("RESULT:", "all current-implementation properties hold" if allok and sane else "FAILURE")
    return 0 if allok and sane else 1


if __name__ == "__main__":
    sys.exit(main())
