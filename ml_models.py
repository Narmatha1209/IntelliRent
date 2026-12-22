"""
IntelliRent trained ML models (pure Python, no scikit-learn)
-------------------------------------------------------------
1. Rental price model
   Random Forest that predicts rent per day from car type, brand, fuel,
   transmission, location and seats. Trained on the cars listed on the platform.

2. Car recommendation model
   Random Forest that learns which cars customers actually book. Training rows
   are (customer, car) pairs built from booking history: booked cars are
   positive examples, cars the customer never booked are sampled negatives.
   The model scores how likely a customer is to book a car given the match
   between the car and the customer's saved preferences.

Both models are saved as JSON next to this file and retrained automatically
when the underlying data changes. When there is not enough data, the functions
return None so app.py can fall back to its statistical / rule-based logic.
"""

from collections import defaultdict
from datetime import datetime
from pathlib import Path
import json
import os
import random

from pure_forest import train_forest, predict_forest, holdout_metrics


MODEL_VERSION = 1
PRICE_MODEL_PATH = Path(__file__).with_name("price_model.json")
RECOMMENDATION_MODEL_PATH = Path(__file__).with_name("recommendation_model.json")
ACTIVE_BOOKINGS_SQL = "('pending', 'confirmed', 'completed')"

_cache = {}


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def _norm(value):
    text = "" if value is None else str(value).strip()
    return text if text else "Unknown"


def _to_float(value, default=0.0):
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _save_model(path, artifact):
    temp = path.with_name(path.name + ".tmp")
    with open(temp, "w", encoding="utf-8") as model_file:
        json.dump(artifact, model_file)
    os.replace(temp, path)  # atomic: readers never see a half-written file


def _load_model(path):
    if not path.exists():
        return None
    try:
        modified = path.stat().st_mtime
        cached = _cache.get(path)
        if cached and cached[0] == modified:
            return cached[1]
        with open(path, "r", encoding="utf-8") as model_file:
            artifact = json.load(model_file)
        if artifact.get("model_version") != MODEL_VERSION:
            return None
        _cache[path] = (modified, artifact)
        return artifact
    except Exception as error:
        print("Load ML Model Error:", error)
        return None


# ---------------------------------------------------------------------------
# 1. Rental price model
# ---------------------------------------------------------------------------

PRICE_CATEGORICAL = ["car_type", "brand", "fuel_type", "transmission", "location"]
PRICE_FEATURES = PRICE_CATEGORICAL + ["seating_capacity"]
MIN_PRICE_CARS = 5
PRICE_PARAMS = dict(n_trees=60, max_depth=6, min_leaf=2,
                    max_features=None, max_samples=4000, seed=42)


def _price_row(car_type, brand, fuel_type, transmission, location, seats):
    try:
        seats = int(seats or 0)
    except (TypeError, ValueError):
        seats = 0
    return [_norm(car_type), _norm(brand), _norm(fuel_type),
            _norm(transmission), _norm(location), seats]


def _load_price_training(cursor):
    # base_rent_per_day is the owner's own price, so the model is not trained
    # on prices that earlier AI suggestions already changed.
    cursor.execute(
        """
        SELECT car_type, brand, fuel_type, transmission, location,
               seating_capacity,
               COALESCE(base_rent_per_day, rent_per_day) AS price
        FROM cars
        WHERE COALESCE(base_rent_per_day, rent_per_day) > 0
        """
    )
    rows, targets = [], []
    for car in cursor.fetchall():
        rows.append(_price_row(car.get("car_type"), car.get("brand"),
                               car.get("fuel_type"), car.get("transmission"),
                               car.get("location"), car.get("seating_capacity")))
        targets.append(_to_float(car.get("price")))
    return rows, targets


def _price_signature(targets):
    return f"{len(targets)}:{round(sum(targets))}"


def _leave_one_out(rows, targets, n_categorical, params):
    """Honest accuracy for small data: predict each car using all the others."""
    model_errors, baseline_errors = [], []
    for i in range(len(rows)):
        train_rows = rows[:i] + rows[i + 1:]
        train_targets = targets[:i] + targets[i + 1:]
        trees = train_forest(train_rows, train_targets, n_categorical, **params)
        model_errors.append(abs(predict_forest(trees, rows[i]) - targets[i]))
        baseline = sum(train_targets) / len(train_targets)
        baseline_errors.append(abs(baseline - targets[i]))
    return (sum(model_errors) / len(model_errors),
            sum(baseline_errors) / len(baseline_errors))


def _fit_price_model(rows, targets):
    n_cat = len(PRICE_CATEGORICAL)
    info = {}
    if len(rows) <= 60:
        mae, baseline = _leave_one_out(rows, targets, n_cat, PRICE_PARAMS)
        info = {"validation": "leave-one-out", "mae": round(mae, 2),
                "baseline_mae": round(baseline, 2)}
    elif len(rows) >= 50:
        mae, rmse, r2 = holdout_metrics(rows, targets, n_cat, PRICE_PARAMS)
        info = {"validation": "80/20 holdout", "mae": round(mae, 2),
                "rmse": round(rmse, 2),
                "r2": round(r2, 4) if r2 is not None else None}

    trees = train_forest(rows, targets, n_cat, **PRICE_PARAMS)
    artifact = {
        "model_version": MODEL_VERSION,
        "algorithm": "Pure Python Random Forest Regressor",
        "target": "rent per day (INR)",
        "features": PRICE_FEATURES,
        "trained_at": datetime.now().isoformat(timespec="seconds"),
        "training_rows": len(rows),
        "signature": _price_signature(targets),
        "trees": trees,
    }
    _save_model(PRICE_MODEL_PATH, artifact)
    return {"success": True, "model": "rental price", "training_rows": len(rows),
            "n_trees": PRICE_PARAMS["n_trees"], **info}


def train_price_model(cursor):
    try:
        rows, targets = _load_price_training(cursor)
        if len(rows) < MIN_PRICE_CARS:
            return {"success": False, "model": "rental price",
                    "message": f"At least {MIN_PRICE_CARS} listed cars are needed."}
        return _fit_price_model(rows, targets)
    except Exception as error:
        print("Train Price Model Error:", error)
        return {"success": False, "model": "rental price", "message": str(error)}


def _ensure_price_model(cursor):
    rows, targets = _load_price_training(cursor)
    if len(rows) < MIN_PRICE_CARS:
        return None
    artifact = _load_model(PRICE_MODEL_PATH)
    if artifact and artifact.get("signature") == _price_signature(targets):
        return artifact
    result = _fit_price_model(rows, targets)  # data changed: retrain
    return _load_model(PRICE_MODEL_PATH) if result.get("success") else None


def predict_new_car_price(cursor, location, car_type="", brand="",
                          fuel_type="", transmission="", seating_capacity=None):
    """Predict a daily rent for a car that is about to be listed, or None."""
    try:
        artifact = _ensure_price_model(cursor)
        if artifact is None:
            return None
        row = _price_row(car_type, brand, fuel_type, transmission,
                         location, seating_capacity)
        price = predict_forest(artifact["trees"], row)
        return {"price": max(50.0, price),
                "training_cars": artifact["training_rows"],
                "trained_at": artifact.get("trained_at")}
    except Exception as error:
        print("Predict New Car Price Error:", error)
        return None


# ---------------------------------------------------------------------------
# 2. Car recommendation model
# ---------------------------------------------------------------------------

REC_CATEGORICAL = ["car_type", "fuel_type"]
REC_NUMERIC = ["type_match", "fuel_match", "location_match",
               "within_budget", "price_ratio"]
REC_FEATURES = REC_CATEGORICAL + REC_NUMERIC
MIN_POSITIVES = 20
NEGATIVES_PER_POSITIVE = 3
REC_PARAMS = dict(n_trees=40, max_depth=6, min_leaf=3,
                  max_features=None, max_samples=4000, seed=42)


def _same(a, b):
    a = ("" if a is None else str(a)).strip().lower()
    b = ("" if b is None else str(b)).strip().lower()
    return 1 if a and a == b else 0


def _rec_row(car, preferences):
    budget = _to_float(preferences.get("budget_per_day"))
    rent = _to_float(car.get("rent_per_day"))
    ratio = round(min(rent / budget, 3.0), 2) if budget > 0 else 3.0
    return [
        _norm(car.get("car_type")),
        _norm(car.get("fuel_type")),
        _same(car.get("car_type"), preferences.get("preferred_car_type")),
        _same(car.get("fuel_type"), preferences.get("preferred_fuel_type")),
        _same(car.get("location"), preferences.get("preferred_location")),
        1 if budget > 0 and rent <= budget else 0,
        ratio,
    ]


def _count_positive_pairs(cursor):
    cursor.execute(
        f"""
        SELECT COUNT(*) AS n FROM (
            SELECT DISTINCT b.customer_id, b.car_id
            FROM bookings b
            JOIN customer_preferences cp ON cp.customer_id = b.customer_id
            WHERE b.booking_status IN {ACTIVE_BOOKINGS_SQL}
        ) pairs
        """
    )
    return int((cursor.fetchone() or {}).get("n") or 0)


def _build_recommendation_training(cursor):
    cursor.execute(
        """
        SELECT cp.customer_id, cp.preferred_car_type, cp.preferred_fuel_type,
               cp.budget_per_day, cp.preferred_location
        FROM customer_preferences cp
        JOIN (SELECT customer_id, MAX(preference_id) AS pid
              FROM customer_preferences GROUP BY customer_id) latest
          ON cp.preference_id = latest.pid
        """
    )
    preferences = {int(r["customer_id"]): r for r in cursor.fetchall()}

    cursor.execute(
        f"""
        SELECT DISTINCT customer_id, car_id FROM bookings
        WHERE booking_status IN {ACTIVE_BOOKINGS_SQL}
        """
    )
    booked = defaultdict(set)
    for r in cursor.fetchall():
        booked[int(r["customer_id"])].add(int(r["car_id"]))

    cursor.execute(
        "SELECT car_id, car_type, fuel_type, location, rent_per_day FROM cars"
    )
    cars = {int(r["car_id"]): r for r in cursor.fetchall()}

    rng = random.Random(42)
    car_ids = sorted(cars)
    rows, targets, positives = [], [], 0

    for customer_id in sorted(booked):
        preference = preferences.get(customer_id)
        if preference is None:
            continue
        for car_id in sorted(booked[customer_id]):
            if car_id not in cars:
                continue
            positives += 1
            rows.append(_rec_row(cars[car_id], preference))
            targets.append(1.0)
            candidates = [c for c in car_ids if c not in booked[customer_id]]
            for negative_id in rng.sample(
                    candidates, min(NEGATIVES_PER_POSITIVE, len(candidates))):
                rows.append(_rec_row(cars[negative_id], preference))
                targets.append(0.0)

    return rows, targets, positives


def _fit_recommendation_model(rows, targets, positives):
    n_cat = len(REC_CATEGORICAL)
    info = {}
    if len(rows) >= 50:
        mae, rmse, r2 = holdout_metrics(rows, targets, n_cat, REC_PARAMS)
        info = {"validation": "80/20 holdout", "mae": round(mae, 4),
                "rmse": round(rmse, 4),
                "r2": round(r2, 4) if r2 is not None else None}

    trees = train_forest(rows, targets, n_cat, **REC_PARAMS)
    artifact = {
        "model_version": MODEL_VERSION,
        "algorithm": "Pure Python Random Forest Regressor",
        "target": "probability that a customer books a car",
        "features": REC_FEATURES,
        "trained_at": datetime.now().isoformat(timespec="seconds"),
        "training_rows": len(rows),
        "positive_examples": positives,
        "signature": str(positives),
        "trees": trees,
    }
    _save_model(RECOMMENDATION_MODEL_PATH, artifact)
    return {"success": True, "model": "car recommendation",
            "training_rows": len(rows), "positive_examples": positives,
            "negative_examples": len(rows) - positives,
            "n_trees": REC_PARAMS["n_trees"], **info}


def train_recommendation_model(cursor):
    try:
        rows, targets, positives = _build_recommendation_training(cursor)
        if positives < MIN_POSITIVES:
            return {"success": False, "model": "car recommendation",
                    "message": (f"At least {MIN_POSITIVES} bookings from customers "
                                f"with saved preferences are needed "
                                f"(found {positives}).")}
        return _fit_recommendation_model(rows, targets, positives)
    except Exception as error:
        print("Train Recommendation Model Error:", error)
        return {"success": False, "model": "car recommendation",
                "message": str(error)}


def _ensure_recommendation_model(cursor):
    positives = _count_positive_pairs(cursor)
    if positives < MIN_POSITIVES:
        return None
    artifact = _load_model(RECOMMENDATION_MODEL_PATH)
    if artifact and artifact.get("signature") == str(positives):
        return artifact
    rows, targets, positives = _build_recommendation_training(cursor)
    if positives < MIN_POSITIVES:
        return None
    result = _fit_recommendation_model(rows, targets, positives)  # data changed
    return _load_model(RECOMMENDATION_MODEL_PATH) if result.get("success") else None


def rank_cars_with_model(cursor, preferences, cars):
    """Return {car_id: booking likelihood}, or None to use the rule-based score."""
    try:
        artifact = _ensure_recommendation_model(cursor)
        if artifact is None:
            return None
        return {
            car["car_id"]: max(0.0, predict_forest(artifact["trees"],
                                                   _rec_row(car, preferences)))
            for car in cars
        }
    except Exception as error:
        print("Rank Cars With Model Error:", error)
        return None


# ---------------------------------------------------------------------------
# Train everything (used by the owner-only API endpoint)
# ---------------------------------------------------------------------------

def train_all_models(cursor):
    return {
        "price": train_price_model(cursor),
        "recommendation": train_recommendation_model(cursor),
    }
