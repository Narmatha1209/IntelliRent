
from db import get_db_connection
from datetime import date, timedelta
from decimal import Decimal
import random

# ----------------------------------
# Configuration
# ----------------------------------

START_DATE = date(2025, 1, 1)
END_DATE = date(2026, 12, 18)

DISTRICT_CARS = {
    "Chennai": {10: 65},
    "Coimbatore": {9: 55},
    "Trichy": {8: 45},
    "Karur": {
        1: 7,
        3: 7,
        4: 7,
        5: 7,
        6: 7
    }
}

EXPECTED_LOCATIONS = {
    1: "Karur",
    3: "Karur",
    4: "Karur",
    5: "Karur",
    6: "Karur",
    8: "Trichy",
    9: "Coimbatore",
    10: "Chennai"
}

rng = random.Random(42)

connection = get_db_connection()

if connection is None:
    print("Database connection failed.")
    raise SystemExit

cursor = connection.cursor()

try:
    connection.start_transaction()

    # Get all 250 synthetic customers
    cursor.execute("""
        SELECT user_id
        FROM users
        WHERE email LIKE 'customer%@example.test'
          AND role = 'customer'
        ORDER BY user_id
    """)

    customer_ids = [row[0] for row in cursor.fetchall()]

    if len(customer_ids) < 200:
        raise Exception("At least 200 demo customers are required.")

    customer_ids = customer_ids[:200]

    # Prevent accidental duplicate execution
    placeholders = ",".join(["%s"] * len(customer_ids))

    cursor.execute(
        f"""
        SELECT COUNT(*)
        FROM bookings
        WHERE customer_id IN ({placeholders})
        """,
        tuple(customer_ids)
    )

    existing_demo_bookings = cursor.fetchone()[0]

    if existing_demo_bookings > 0:
        raise Exception(
            "Some selected demo customers already have bookings. "
            "Stopping to prevent duplicate demo data."
        )

    # Read car details and existing bookings
    car_ids = list(EXPECTED_LOCATIONS.keys())
    car_placeholders = ",".join(["%s"] * len(car_ids))

    cursor.execute(
        f"""
        SELECT car_id, location, rent_per_day
        FROM cars
        WHERE car_id IN ({car_placeholders})
        """,
        tuple(car_ids)
    )

    cars = {}

    for car_id, location, rent_per_day in cursor.fetchall():
        if location != EXPECTED_LOCATIONS[car_id]:
            raise Exception(
                f"Location mismatch for car {car_id}: {location}"
            )

        cars[car_id] = {
            "location": location,
            "rent": Decimal(str(rent_per_day))
        }

    if len(cars) != len(car_ids):
        raise Exception("One or more expected cars were not found.")

    reservations = {car_id: [] for car_id in car_ids}

    cursor.execute(
        f"""
        SELECT car_id, pickup_date, return_date
        FROM bookings
        WHERE car_id IN ({car_placeholders})
        """,
        tuple(car_ids)
    )

    for car_id, pickup, returned in cursor.fetchall():
        reservations[car_id].append((pickup, returned))

    # Generate bookings without overlaps.
    # One full day is kept between consecutive bookings.
    generated = []

    for district, car_allocations in DISTRICT_CARS.items():

        for car_id, required_count in car_allocations.items():

            created_for_car = 0

            for attempt in range(50000):

                if created_for_car == required_count:
                    break

                total_window_days = (END_DATE - START_DATE).days

                start = START_DATE + timedelta(
                    days=rng.randint(0, total_window_days - 3)
                )

                duration = rng.choice([1, 2, 3])
                returned = start + timedelta(days=duration)

                if returned > END_DATE:
                    continue

                conflict = False

                for old_start, old_end in reservations[car_id]:

                    # One-day buffer on both sides
                    if (
                        start <= old_end + timedelta(days=1)
                        and returned >= old_start - timedelta(days=1)
                    ):
                        conflict = True
                        break

                if conflict:
                    continue

                reservations[car_id].append((start, returned))

                generated.append({
                    "car_id": car_id,
                    "customer_id": customer_ids[len(generated)],
                    "location": district,
                    "pickup": start,
                    "return": returned,
                    "days": duration,
                    "amount": cars[car_id]["rent"] * duration
                })

                created_for_car += 1

            if created_for_car != required_count:
                raise Exception(
                    f"Could not generate {required_count} bookings "
                    f"for car {car_id}. No records were inserted."
                )

    if len(generated) != 200:
        raise Exception("Generated booking count is not 200.")

    # Insert all 200 bookings together
    insert_sql = """
        INSERT INTO bookings (
            car_id,
            customer_id,
            pickup_location,
            pickup_date,
            return_date,
            total_days,
            rent_amount,
            booking_status
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, 'completed')
    """

    for booking in generated:
        cursor.execute(
            insert_sql,
            (
                booking["car_id"],
                booking["customer_id"],
                booking["location"],
                booking["pickup"],
                booking["return"],
                booking["days"],
                booking["amount"]
            )
        )

    connection.commit()

    print("\nSUCCESS: 200 demo bookings created.")

    for district, allocation in DISTRICT_CARS.items():
        total = sum(allocation.values())
        print(f"{district}: {total} bookings")

    print(f"\nTotal inserted: {len(generated)}")
    print("Existing bookings and payment records were preserved.")

except Exception as e:
    connection.rollback()
    print("\nERROR:", e)
    print("Transaction rolled back. No partial insert was committed.")

finally:
    cursor.close()
    connection.close()
