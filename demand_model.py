"""
IntelliRent ML Demand Model (pure Python)
-----------------------------------------
Random Forest regressor implemented with the Python standard library only.
No scikit-learn, numpy, pandas or joblib is required.

Target:
    Number of completed bookings for a car on a pickup date.

Training rows:
    One row per car per calendar day, including days with zero completed
    bookings. This avoids training only on days that already had bookings.

Public functions kept for compatibility with app.py:
    learn_demand_pattern(cursor)
    season_for(pattern, today=None)
    demand_level_for(car_bookings, platform_average)
    refresh_demand_for_cars(cursor, car_ids)
    build_demand_insights(cursor)
    train_demand_model(cursor)
    load_demand_model()
    predict_car_demand(cursor, car_id, target_date=None)
"""

from datetime import date, datetime, timedelta
from pathlib import Path
import json

from pure_forest import train_forest, predict_forest, holdout_metrics


# ---------------------------------------------------------------------------
# Existing labels / settings retained for app.py compatibility
# ---------------------------------------------------------------------------

LEVEL_LOW = "Low"
LEVEL_MEDIUM = "Medium"
LEVEL_HIGH = "High"

SEASON_OFF_PEAK = "Off-peak"
SEASON_NORMAL = "Normal"
SEASON_PEAK = "Festival"

ACTIVE_STATUS_SQL = "booking_status IN ('pending', 'confirmed', 'completed')"
MIN_HISTORY = 10
PEAK_RATIO = 1.25
OFF_PEAK_RATIO = 0.75
HIGH_DEMAND_RATIO = 1.3
LOW_DEMAND_RATIO = 0.7

WEEKDAY_NAMES = {
    1: "Sunday", 2: "Monday", 3: "Tuesday", 4: "Wednesday",
    5: "Thursday", 6: "Friday", 7: "Saturday",
}
MONTH_NAMES = {
    1: "January", 2: "February", 3: "March", 4: "April",
    5: "May", 6: "June", 7: "July", 8: "August",
    9: "September", 10: "October", 11: "November", 12: "December",
}

# The model is stored as JSON (the old scikit-learn .pkl file is not used).
MODEL_PATH = Path(__file__).with_name("demand_model.json")
MODEL_VERSION = 2

CATEGORICAL_FEATURES = ["car_type", "fuel_type", "location"]
NUMERIC_FEATURES = ["weekday", "month", "day_of_month", "is_weekend"]
FEATURE_COLUMNS = CATEGORICAL_FEATURES + NUMERIC_FEATURES
CATEGORICAL_COUNT = len(CATEGORICAL_FEATURES)

# Random Forest settings. Kept modest so pure Python training stays quick.
N_TREES = 40
MAX_DEPTH = 8
MIN_SAMPLES_LEAF = 3
MAX_FEATURES = 4          # features tried at each split (out of 7)
MAX_SAMPLES_PER_TREE = 4000
RANDOM_SEED = 42


# ---------------------------------------------------------------------------
# Existing statistical insight functions
# ---------------------------------------------------------------------------

def learn_demand_pattern(cursor):
    """Count eligible bookings per weekday and month of pickup."""
    cursor.execute(
        f"""
        SELECT DAYOFWEEK(pickup_date) AS bucket, COUNT(*) AS n
        FROM bookings
        WHERE {ACTIVE_STATUS_SQL}
        GROUP BY DAYOFWEEK(pickup_date)
        """
    )
    weekday = {int(row["bucket"]): int(row["n"]) for row in cursor.fetchall()}

    cursor.execute(
        f"""
        SELECT MONTH(pickup_date) AS bucket, COUNT(*) AS n
        FROM bookings
        WHERE {ACTIVE_STATUS_SQL}
        GROUP BY MONTH(pickup_date)
        """
    )
    month = {int(row["bucket"]): int(row["n"]) for row in cursor.fetchall()}

    return {"weekday": weekday, "month": month, "total": sum(weekday.values())}


def season_for(pattern, today=None):
    """Estimate seasonal booking activity from historical month counts."""
    today = today or date.today()
    month_counts = pattern["month"]

    if pattern["total"] < MIN_HISTORY or len(month_counts) < 2:
        return SEASON_NORMAL

    average = pattern["total"] / len(month_counts)
    ratio = month_counts.get(today.month, 0) / average if average else 1

    if ratio >= PEAK_RATIO:
        return SEASON_PEAK
    if ratio <= OFF_PEAK_RATIO:
        return SEASON_OFF_PEAK
    return SEASON_NORMAL


def demand_level_for(car_bookings, platform_average):
    """Convert a booking count into the existing Low / Medium / High labels."""
    if platform_average <= 0:
        return LEVEL_MEDIUM

    ratio = float(car_bookings) / float(platform_average)
    if ratio >= HIGH_DEMAND_RATIO:
        return LEVEL_HIGH
    if ratio <= LOW_DEMAND_RATIO:
        return LEVEL_LOW
    return LEVEL_MEDIUM


def refresh_demand_for_cars(cursor, car_ids):
    """
    Refresh legacy car_demand rows.

    This function is intentionally retained because existing app.py routes
    already call it. It continues to write the same table and column names.
    """
    try:
        car_ids = list(car_ids or [])
        if not car_ids:
            return True

        pattern = learn_demand_pattern(cursor)
        season = season_for(pattern)

        cursor.execute(
            f"""
            SELECT COUNT(*) AS n
            FROM bookings
            WHERE {ACTIVE_STATUS_SQL}
              AND booking_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
            """
        )
        recent_total = int(cursor.fetchone()["n"] or 0)

        cursor.execute("SELECT COUNT(*) AS n FROM cars")
        total_cars = max(int(cursor.fetchone()["n"] or 0), 1)
        platform_average = recent_total / total_cars

        for car_id in car_ids:
            cursor.execute(
                f"""
                SELECT COUNT(*) AS n
                FROM bookings
                WHERE car_id = %s
                  AND {ACTIVE_STATUS_SQL}
                  AND booking_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
                """,
                (car_id,),
            )
            booking_count = int(cursor.fetchone()["n"] or 0)
            level = demand_level_for(booking_count, platform_average)

            cursor.execute(
                "SELECT car_id FROM car_demand WHERE car_id = %s", (car_id,)
            )
            if cursor.fetchone():
                cursor.execute(
                    """
                    UPDATE car_demand
                    SET demand_level = %s, booking_count = %s, season = %s,
                        recorded_date = CURDATE()
                    WHERE car_id = %s
                    """,
                    (level, booking_count, season, car_id),
                )
            else:
                cursor.execute(
                    """
                    INSERT INTO car_demand
                        (car_id, demand_level, booking_count, season, recorded_date)
                    VALUES (%s, %s, %s, %s, CURDATE())
                    """,
                    (car_id, level, booking_count, season),
                )
        return True

    except Exception as error:
        print("Refresh Demand Error:", error)
        return False


def build_demand_insights(cursor):
    """Return weekday/month demand summaries for the existing dashboard."""
    pattern = learn_demand_pattern(cursor)
    total = pattern["total"]

    weekday_average = total / 7 if total else 0
    weekdays = []
    for bucket in (2, 3, 4, 5, 6, 7, 1):
        count = pattern["weekday"].get(bucket, 0)
        weekdays.append({
            "day": WEEKDAY_NAMES[bucket],
            "bookings": count,
            "demand_index": round(count / weekday_average * 100)
            if weekday_average else 0,
        })

    month_average = total / len(pattern["month"]) if pattern["month"] else 0
    months = []
    for bucket in range(1, 13):
        count = pattern["month"].get(bucket, 0)
        months.append({
            "month": MONTH_NAMES[bucket],
            "bookings": count,
            "demand_index": round(count / month_average * 100)
            if month_average else 0,
        })

    busiest_weekday = (
        max(weekdays, key=lambda item: item["bookings"])["day"] if total else None
    )
    busiest_month = (
        max(months, key=lambda item: item["bookings"])["month"] if total else None
    )

    return {
        "total_bookings_analyzed": total,
        "enough_data": total >= MIN_HISTORY,
        "min_bookings_needed": MIN_HISTORY,
        "current_season": season_for(pattern),
        "busiest_weekday": busiest_weekday,
        "busiest_month": busiest_month,
        "weekdays": weekdays,
        "months": months,
    }


# ---------------------------------------------------------------------------
# Random Forest (shared pure Python implementation lives in pure_forest.py)
# ---------------------------------------------------------------------------
# A row is a plain list: [car_type, fuel_type, location, weekday, month,
# day_of_month, is_weekend]. The first CATEGORICAL_COUNT columns are categorical.

FOREST_PARAMS = dict(
    n_trees=N_TREES,
    max_depth=MAX_DEPTH,
    min_leaf=MIN_SAMPLES_LEAF,
    max_features=MAX_FEATURES,
    max_samples=MAX_SAMPLES_PER_TREE,
    seed=RANDOM_SEED,
)


def _train_forest(rows, targets):
    return train_forest(rows, targets, CATEGORICAL_COUNT, **FOREST_PARAMS)


def _predict_forest(trees, row):
    return predict_forest(trees, row)


def _holdout_metrics(rows, targets):
    return holdout_metrics(rows, targets, CATEGORICAL_COUNT, FOREST_PARAMS)


# ---------------------------------------------------------------------------
# Dataset creation, training, saving
# ---------------------------------------------------------------------------

def _normalise_category(value):
    if value is None or str(value).strip() == "":
        return "Unknown"
    return str(value).strip()


def _feature_row(car_type, fuel_type, location, day):
    """Build one feature row (same order as FEATURE_COLUMNS)."""
    return [
        _normalise_category(car_type),
        _normalise_category(fuel_type),
        _normalise_category(location),
        day.weekday(),            # Monday=0 ... Sunday=6
        day.month,
        day.day,
        1 if day.weekday() >= 5 else 0,
    ]


def _build_training_data(cursor):
    """
    Build a daily car-level dataset as (rows, targets, car_ids).

    Only completed bookings with pickup_date <= yesterday are used as the
    supervised target. A full daily calendar is generated for each car from
    its created date (or earliest booking date) through yesterday, so dates
    with zero completed bookings are included as target=0.
    """
    cursor.execute(
        """
        SELECT
            c.car_id,
            COALESCE(c.car_type, 'Unknown') AS car_type,
            COALESCE(c.fuel_type, 'Unknown') AS fuel_type,
            COALESCE(c.location, 'Unknown') AS location,
            DATE(c.created_at) AS car_created_date,
            MIN(b.pickup_date) AS first_booking_date
        FROM cars c
        LEFT JOIN bookings b
            ON b.car_id = c.car_id
           AND b.booking_status = 'completed'
           AND b.pickup_date < CURDATE()
        GROUP BY c.car_id, c.car_type, c.fuel_type, c.location, DATE(c.created_at)
        """
    )
    cars = cursor.fetchall()

    if not cars:
        raise ValueError("No cars found. Add car records before training.")

    cursor.execute(
        """
        SELECT car_id, pickup_date, COUNT(*) AS booking_count
        FROM bookings
        WHERE booking_status = 'completed'
          AND pickup_date < CURDATE()
        GROUP BY car_id, pickup_date
        """
    )
    booking_rows = cursor.fetchall()

    booking_counts = {}
    for row in booking_rows:
        pickup = row["pickup_date"]
        if isinstance(pickup, datetime):
            pickup = pickup.date()
        booking_counts[(int(row["car_id"]), pickup)] = int(row["booking_count"])

    yesterday = date.today() - timedelta(days=1)
    rows = []
    targets = []
    car_ids = []

    for car in cars:
        car_id = int(car["car_id"])
        created_date = car.get("car_created_date")
        first_booking_date = car.get("first_booking_date")

        if isinstance(created_date, datetime):
            created_date = created_date.date()
        if isinstance(first_booking_date, datetime):
            first_booking_date = first_booking_date.date()

        # Start from the earlier of the creation date and first booking so
        # booking days are never left out of the calendar.
        candidates = [d for d in (created_date, first_booking_date) if d]
        start_date = min(candidates) if candidates else None
        if start_date is None:
            # Cars with no history still contribute recent zero-demand
            # examples, but not artificial years of zero history.
            start_date = yesterday - timedelta(days=89)

        if start_date > yesterday:
            continue

        current_day = start_date
        while current_day <= yesterday:
            rows.append(_feature_row(
                car.get("car_type"), car.get("fuel_type"),
                car.get("location"), current_day,
            ))
            targets.append(float(booking_counts.get((car_id, current_day), 0)))
            car_ids.append(car_id)
            current_day += timedelta(days=1)

    if not rows:
        raise ValueError("No historical daily records are available for training.")

    return rows, targets, car_ids


def train_demand_model(cursor):
    """
    Train and save the pure Python Random Forest demand model.

    Returns a JSON-friendly dictionary suitable for a Flask API response.
    """
    global _MODEL_CACHE
    try:
        rows, targets, car_ids = _build_training_data(cursor)

        if len(rows) < 30:
            return {
                "success": False,
                "message": (
                    "Not enough daily training rows. At least 30 rows are "
                    "required; add more historical booking data."
                ),
                "training_rows": len(rows),
            }

        mae = rmse = r2 = None
        if len(rows) >= 50 and len(set(targets)) > 1:
            mae, rmse, r2 = _holdout_metrics(rows, targets)

        # Refit on all rows before saving the production/demo model.
        trees = _train_forest(rows, targets)

        artifact = {
            "model_version": MODEL_VERSION,
            "algorithm": "Pure Python Random Forest Regressor",
            "feature_columns": FEATURE_COLUMNS,
            "trained_at": datetime.now().isoformat(timespec="seconds"),
            "training_rows": len(rows),
            "target_description": "completed bookings per car per pickup date",
            "trees": trees,
        }
        with open(MODEL_PATH, "w", encoding="utf-8") as model_file:
            json.dump(artifact, model_file)
        _MODEL_CACHE = None  # force reload of the freshly trained model

        zero_days = sum(1 for t in targets if t == 0)
        return {
            "success": True,
            "message": "ML demand model trained and saved successfully.",
            "algorithm": "Pure Python Random Forest Regressor",
            "n_trees": N_TREES,
            "model_file": MODEL_PATH.name,
            "training_rows": len(rows),
            "cars_in_training": len(set(car_ids)),
            "zero_booking_days": zero_days,
            "booking_days": len(targets) - zero_days,
            "mae": round(mae, 4) if mae is not None else None,
            "rmse": round(rmse, 4) if rmse is not None else None,
            "r2": round(r2, 4) if r2 is not None else None,
            "evaluation_note": (
                "Metrics are a holdout estimate, not a guarantee of real-world "
                "accuracy. The dataset is small and may contain demonstration data."
            ),
        }

    except Exception as error:
        print("Train Demand Model Error:", error)
        return {
            "success": False,
            "message": str(error),
        }


_MODEL_CACHE = None  # (file modified time, artifact)


def load_demand_model():
    """Load the saved model. Return None if it has not been trained yet."""
    global _MODEL_CACHE
    if not MODEL_PATH.exists():
        return None
    try:
        modified = MODEL_PATH.stat().st_mtime
        if _MODEL_CACHE and _MODEL_CACHE[0] == modified:
            return _MODEL_CACHE[1]

        with open(MODEL_PATH, "r", encoding="utf-8") as model_file:
            artifact = json.load(model_file)
        if artifact.get("model_version") != MODEL_VERSION:
            print("Saved demand model version is outdated. Please retrain.")
            return None

        _MODEL_CACHE = (modified, artifact)
        return artifact
    except Exception as error:
        print("Load Demand Model Error:", error)
        return None


def predict_car_demand(cursor, car_id, target_date=None):
    """
    Predict expected bookings for one car on target_date.

    Returns None when no trained model exists or the car cannot be found.
    """
    artifact = load_demand_model()
    if artifact is None:
        return None

    target_date = target_date or date.today()
    if isinstance(target_date, datetime):
        target_date = target_date.date()
    if isinstance(target_date, str):
        target_date = datetime.strptime(target_date, "%Y-%m-%d").date()

    cursor.execute(
        """
        SELECT
            car_id,
            COALESCE(car_type, 'Unknown') AS car_type,
            COALESCE(fuel_type, 'Unknown') AS fuel_type,
            COALESCE(location, 'Unknown') AS location
        FROM cars
        WHERE car_id = %s
        """,
        (car_id,),
    )
    car = cursor.fetchone()
    if not car:
        return None

    row = _feature_row(
        car.get("car_type"), car.get("fuel_type"),
        car.get("location"), target_date,
    )
    prediction = max(0.0, float(_predict_forest(artifact["trees"], row)))

    return {
        "success": True,
        "predicted_bookings": round(prediction, 3),
        "demand_level": (
            LEVEL_HIGH if prediction >= 1.5
            else LEVEL_MEDIUM if prediction >= 0.5
            else LEVEL_LOW
        ),
        "model_trained_at": artifact.get("trained_at"),
        "training_rows": artifact.get("training_rows"),
    }
