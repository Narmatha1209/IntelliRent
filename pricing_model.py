"""
IntelliRent ML Dynamic Pricing
------------------------------
Uses trained demand predictions to calculate a transparent, bounded
suggested rental price.

Backward-compatible function:
    predict_rental_price(base_price, demand_level, booking_count, season)

ML integration:
    Pass predicted_demand=<predicted daily booking count>.
"""


def _safe_float(value, default=0.0):
    try:
        number = float(value)
        if number != number or number in (float("inf"), float("-inf")):
            return default
        return number
    except (TypeError, ValueError):
        return default


def _demand_multiplier(predicted_demand):
    """Convert predicted daily bookings into a conservative price adjustment."""
    demand = max(0.0, _safe_float(predicted_demand))

    if demand >= 2.5:
        return 1.10, "High"
    if demand >= 1.5:
        return 1.05, "High"
    if demand < 0.5:
        return 0.95, "Low"
    return 1.00, "Medium"


def predict_rental_price(
    base_price,
    demand_level=None,
    booking_count=0,
    season=None,
    predicted_demand=None,
):
    """
    Calculate suggested daily rental price.

    If predicted_demand is supplied by the trained ML model, it is the primary
    demand signal. Otherwise, the original rule-based calculation is retained
    as a fallback so current app.py calls remain compatible.
    """
    base_price = _safe_float(base_price)
    if base_price <= 0:
        raise ValueError("base_price must be greater than zero")

    if predicted_demand is not None:
        multiplier, _ = _demand_multiplier(predicted_demand)
        price = base_price * multiplier
    else:
        # Legacy fallback for existing routes until app.py is integrated.
        price = base_price

        if demand_level == "High":
            price += base_price * 0.15
        elif demand_level == "Medium":
            price += base_price * 0.08

        if season == "Festival":
            price += base_price * 0.10

        safe_booking_count = int(_safe_float(booking_count))
        if safe_booking_count >= 25:
            price += base_price * 0.05
        elif safe_booking_count <= 5:
            price -= base_price * 0.05

    # Keep the suggested price between -10% and +15% of the base price.
    price = min(max(price, base_price * 0.90), base_price * 1.15)
    return int(round(price))


def get_ml_price_details(base_price, predicted_demand):
    """Return price and explanation fields for Flask API responses."""
    multiplier, level = _demand_multiplier(predicted_demand)
    base_price = _safe_float(base_price)
    suggested_price = predict_rental_price(
        base_price,
        predicted_demand=predicted_demand,
    )

    return {
        "base_price": round(base_price, 2),
        "predicted_bookings": round(max(0.0, _safe_float(predicted_demand)), 3),
        "demand_level": level,
        "price_adjustment_percent": round((multiplier - 1.0) * 100, 2),
        "suggested_price": suggested_price,
        "pricing_method": "ML demand prediction",
    }


if __name__ == "__main__":
    print("IntelliRent ML Dynamic Pricing")
    print("--------------------------------")
    print("Example base price: Rs.", 2000)
    print("ML predicted bookings/day:", 2.0)
    print(
        "Suggested price: Rs.",
        predict_rental_price(2000, predicted_demand=2.0),
    )
