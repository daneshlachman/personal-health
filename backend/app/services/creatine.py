"""Daily creatine check-off: one row per day taken."""
import re
from datetime import date, timedelta

from app import db
from app.models import CreatineLog, UserProfile

DEFAULT_DOSE_G = 5
_CREATINE = re.compile(r"creatin", re.IGNORECASE)  # creatine, creatine monohydraat, ...


def mentions_creatine(text: str) -> bool:
    return bool(text and _CREATINE.search(text))


def dose_g(user_id: str) -> float:
    profile = UserProfile.query.filter_by(user_id=user_id).first()
    return (profile.creatine_dose_g if profile else None) or DEFAULT_DOSE_G


def set_taken(user_id: str, day: date, taken: bool = True):
    """Idempotent; the caller commits."""
    row = CreatineLog.query.filter_by(user_id=user_id, date=day).first()
    if taken and not row:
        db.session.add(CreatineLog(user_id=user_id, date=day, dose_g=dose_g(user_id)))
    elif not taken and row:
        db.session.delete(row)


def taken_days(user_id: str, start: date, end: date) -> set:
    rows = CreatineLog.query.filter(
        CreatineLog.user_id == user_id, CreatineLog.date >= start, CreatineLog.date <= end
    ).all()
    return {r.date for r in rows}


def streak(user_id: str, day: date) -> int:
    """Consecutive days taken up to `day`; a day not ticked off yet doesn't break it."""
    taken = taken_days(user_id, day - timedelta(days=366), day)
    d = day if day in taken else day - timedelta(days=1)
    n = 0
    while d in taken:
        n += 1
        d -= timedelta(days=1)
    return n
