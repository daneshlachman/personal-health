"""Whoop OAuth routes: /api/whoop/authorize and /api/whoop/callback."""
from flask import Blueprint, redirect, request, jsonify, current_app
from app import db
from app.routes.chat import _ensure_user
from app.services import whoop
from app.services.energy import local_today

whoop_bp = Blueprint("whoop", __name__)


def _frontend_url():
    from flask import current_app
    return current_app.config.get("FRONTEND_URL", "http://localhost:5173")


@whoop_bp.route("/whoop/authorize")
def authorize():
    user = _ensure_user()
    url = whoop.get_auth_url(
        redirect_uri=current_app.config["WHOOP_REDIRECT_URI"],
        client_id=current_app.config["WHOOP_CLIENT_ID"],
    )
    return redirect(url)


@whoop_bp.route("/whoop/callback")
def callback():
    code = request.args.get("code")
    error = request.args.get("error")

    if error or not code:
        return redirect(f"{_frontend_url()}?whoop_error=1")

    user = _ensure_user()
    try:
        whoop.exchange_code(code, user.id)
    except Exception as e:
        current_app.logger.error(f"Whoop token exchange failed: {e}")
        return redirect(f"{_frontend_url()}?whoop_error=1")

    return redirect(f"{_frontend_url()}?whoop_connected=1")


@whoop_bp.route("/whoop/status")
def status():
    user = _ensure_user()
    connected = whoop.is_connected(user.id)
    return jsonify({"connected": connected})


@whoop_bp.route("/whoop/disconnect", methods=["POST"])
def disconnect():
    from app.models import OAuthToken
    user = _ensure_user()
    OAuthToken.query.filter_by(user_id=user.id, provider="whoop").delete()
    db.session.commit()
    return jsonify({"status": "ok"})


@whoop_bp.route("/whoop/debug")
def debug():
    from app.services.whoop import _get_valid_token
    import requests
    user = _ensure_user()
    token = _get_valid_token(user.id)
    if not token:
        return jsonify({"error": "no token"})
    results = {}
    urls = [
        "https://api.prod.whoop.com/developer/v2/recovery",
        "https://api.prod.whoop.com/developer/v2/activity/sleep",
        "https://api.prod.whoop.com/developer/v2/sleep",
        "https://api.prod.whoop.com/developer/v2/body/measurement",
        "https://api.prod.whoop.com/developer/v2/user/profile/basic",
        "https://api.prod.whoop.com/developer/v2/profile",
    ]
    for url in urls:
        try:
            r = requests.get(url, headers={"Authorization": f"Bearer {token}"}, params={"limit": 1})
            results[url] = {"status": r.status_code, "body": r.text[:200]}
        except Exception as e:
            results[url] = {"error": str(e)}
    # Full recent cycles + sleeps, to check step_count and cycle ↔ sleep mapping
    for key, url in [("cycles", "https://api.prod.whoop.com/developer/v2/cycle"),
                     ("sleeps", "https://api.prod.whoop.com/developer/v2/activity/sleep")]:
        r = requests.get(url, headers={"Authorization": f"Bearer {token}"}, params={"limit": 3})
        results[key] = r.json() if r.ok else {"status": r.status_code, "body": r.text[:500]}
    return jsonify(results)


@whoop_bp.route("/whoop/history")
def history():
    from app.models import WhoopData
    from datetime import date, timedelta
    user = _ensure_user()
    days = int(request.args.get("days", 30))
    since = local_today() - timedelta(days=days)
    records = (
        WhoopData.query
        .filter_by(user_id=user.id)
        .filter(WhoopData.date >= since)
        .order_by(WhoopData.date.asc())
        .all()
    )
    return jsonify([{
        "date": r.date.isoformat(),
        "recovery_score": r.recovery_score,
        "sleep_score": r.sleep_score,
        "hrv_ms": round(r.hrv_ms, 1) if r.hrv_ms else None,
        "resting_hr": r.resting_hr,
        "respiratory_rate": round(r.respiratory_rate, 1) if r.respiratory_rate else None,
        "sleep_duration_hours": round(r.sleep_duration_hours, 1) if r.sleep_duration_hours else None,
        "sleep_needed_hours": round(r.sleep_needed_hours, 1) if r.sleep_needed_hours else None,
        "sleep_consistency_pct": r.sleep_consistency_pct,
        "sleep_efficiency_pct": r.sleep_efficiency_pct,
        "sleep_disturbances": r.sleep_disturbances,
        "step_count": r.step_count,
    } for r in records])


@whoop_bp.route("/whoop/today")
def today():
    from app.models import WhoopData
    from datetime import date
    user = _ensure_user()
    date_str = request.args.get("date")
    target = date.fromisoformat(date_str) if date_str else local_today()
    record = WhoopData.query.filter_by(user_id=user.id, date=target).first()
    if not record:
        return jsonify({"error": "no data"})
    # 30-day averages (same window as /whoop/details) for the Dashboard's HRV / RHR row
    from datetime import timedelta
    recent = (
        WhoopData.query.with_entities(WhoopData.hrv_ms, WhoopData.resting_hr)
        .filter_by(user_id=user.id)
        .filter(WhoopData.date > target - timedelta(days=BASELINE_DAYS), WhoopData.date <= target)
        .all()
    )
    def avg(vals):
        vals = [v for v in vals if v is not None]
        return round(sum(vals) / len(vals), 1) if vals else None
    return jsonify({
        **record.to_dict(),
        "baseline_hrv_ms": avg([r.hrv_ms for r in recent]),
        "baseline_resting_hr": avg([r.resting_hr for r in recent]),
    })


BASELINE_DAYS = 30
TREND_DAYS = 7


def _hours(ms):
    return round(ms / 3_600_000, 2) if ms is not None else None


def _local_clock(iso, offset):
    """Whoop UTC timestamp + its timezone offset → local 'YYYY-MM-DDTHH:MM'."""
    from datetime import datetime, timedelta
    if not iso:
        return None
    t = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    sign = -1 if (offset or "+00:00").startswith("-") else 1
    hh, mm = (offset or "+00:00").lstrip("+-").split(":")
    t = t + sign * timedelta(hours=int(hh), minutes=int(mm))
    return t.strftime("%Y-%m-%dT%H:%M")


def _whoop_detail(r):
    """Everything the recovery and sleep screens show for one day."""
    rec = (r.raw_json or {}).get("score") or {}
    sleep = r.sleep_json or {}
    score = sleep.get("score") or {}
    stages = score.get("stage_summary") or {}
    need = score.get("sleep_needed") or {}

    in_bed = stages.get("total_in_bed_time_milli")
    awake = stages.get("total_awake_time_milli")
    asleep = _hours(in_bed - awake) if in_bed is not None and awake is not None else None
    needed = r.sleep_needed_hours
    return {
        "date": r.date.isoformat(),
        "recovery_score": r.recovery_score,
        "hrv_ms": round(r.hrv_ms, 1) if r.hrv_ms else None,
        "resting_hr": r.resting_hr,
        "respiratory_rate": round(r.respiratory_rate, 1) if r.respiratory_rate else None,
        "spo2_pct": round(rec["spo2_percentage"], 1) if rec.get("spo2_percentage") else None,
        "skin_temp_c": round(rec["skin_temp_celsius"], 1) if rec.get("skin_temp_celsius") else None,
        "sleep_score": r.sleep_score,
        "sleep_consistency_pct": r.sleep_consistency_pct,
        "sleep_efficiency_pct": round(r.sleep_efficiency_pct) if r.sleep_efficiency_pct is not None else None,
        "disturbances": stages.get("disturbance_count", r.sleep_disturbances),
        "sleep_cycles": stages.get("sleep_cycle_count"),
        "bed_start": _local_clock(sleep.get("start"), sleep.get("timezone_offset")),
        "bed_end": _local_clock(sleep.get("end"), sleep.get("timezone_offset")),
        "in_bed_hours": _hours(in_bed) if in_bed is not None else r.sleep_duration_hours,
        "asleep_hours": asleep,
        "sleep_needed_hours": needed,
        "hours_vs_needed_pct": round(100 * asleep / needed) if asleep and needed else None,
        "stages": {
            "awake": _hours(awake),
            "light": _hours(stages.get("total_light_sleep_time_milli")),
            "deep": _hours(stages.get("total_slow_wave_sleep_time_milli")),
            "rem": _hours(stages.get("total_rem_sleep_time_milli")),
        } if stages else None,
        "need": {
            "baseline": _hours(need.get("baseline_milli")),
            "strain": _hours(need.get("need_from_recent_strain_milli")),
            "debt": _hours(need.get("need_from_sleep_debt_milli")),
            "nap": _hours(-abs(need.get("need_from_recent_nap_milli") or 0)),
        } if need else None,
    }


@whoop_bp.route("/whoop/steps")
def steps():
    """Steps for one day: the running total through the day (samples taken at each sync,
    local HH:MM) and the 7 days up to it, plus the 30-day average."""
    from datetime import date, timedelta
    from app.models import WhoopData, WhoopStepSample
    from app.services.energy import LOCAL_TZ
    user = _ensure_user()
    try:
        target = date.fromisoformat(request.args["date"]) if request.args.get("date") else local_today()
    except ValueError:
        return jsonify({"error": "invalid date"}), 400
    rows = (
        WhoopData.query.with_entities(WhoopData.date, WhoopData.step_count)
        .filter_by(user_id=user.id)
        .filter(WhoopData.date > target - timedelta(days=BASELINE_DAYS), WhoopData.date <= target)
        .all()
    )
    by_date = {r.date: r.step_count for r in rows}
    known = [v for v in by_date.values() if v is not None]
    samples = (
        WhoopStepSample.query.filter_by(user_id=user.id, date=target)
        .order_by(WhoopStepSample.taken_at).all()
    )
    return jsonify({
        "date": target.isoformat(),
        "steps": by_date.get(target),
        "avg_30": round(sum(known) / len(known)) if known else None,
        "week": [{"date": (target - timedelta(days=i)).isoformat(), "steps": by_date.get(target - timedelta(days=i))}
                 for i in range(TREND_DAYS - 1, -1, -1)],
        "samples": [{"time": s.taken_at.astimezone(LOCAL_TZ).strftime("%H:%M"), "steps": s.steps} for s in samples],
    })


@whoop_bp.route("/whoop/details")
def details():
    """One day in full, the week up to it, and the 30-day average before it per metric."""
    from datetime import date, timedelta
    from app.models import WhoopData
    user = _ensure_user()
    try:
        target = date.fromisoformat(request.args["date"]) if request.args.get("date") else local_today()
    except ValueError:
        return jsonify({"error": "invalid date"}), 400
    rows = (
        WhoopData.query.filter_by(user_id=user.id)
        .filter(WhoopData.date > target - timedelta(days=BASELINE_DAYS), WhoopData.date <= target)
        .order_by(WhoopData.date).all()
    )
    detail = [_whoop_detail(r) for r in rows]
    by_date = {d["date"]: d for d in detail}
    week = [by_date.get((target - timedelta(days=i)).isoformat())
            or {"date": (target - timedelta(days=i)).isoformat()} for i in range(TREND_DAYS - 1, -1, -1)]

    keys = ["recovery_score", "hrv_ms", "resting_hr", "respiratory_rate", "spo2_pct", "skin_temp_c",
            "sleep_score", "sleep_consistency_pct", "sleep_efficiency_pct", "hours_vs_needed_pct",
            "asleep_hours", "disturbances"]
    baseline = {}
    for k in keys:
        vals = [d[k] for d in detail if d[k] is not None]
        baseline[k] = round(sum(vals) / len(vals), 1) if vals else None
    return jsonify({"day": by_date.get(target.isoformat()), "week": week, "baseline": baseline})
