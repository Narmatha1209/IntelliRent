"""
Generate DEMO booking history so the demand model has data to learn from.

Run from the backend folder:
    python seed_bookings.py            -> adds ~300 demo bookings
    python seed_bookings.py --delete   -> removes only the demo bookings

Demo bookings have pickup_location = 'DEMO-SEED' so they are easy to remove.
Pattern built into the demo data: Friday/Saturday/Sunday pickups are most
common, and April, May, October and December are busier months. After running
it, open the Analytics page as an owner to see the model find that pattern.
"""

import random
import sys
from datetime import date, timedelta

from db import get_db_connection

DEMO_MARKER = "DEMO-SEED"
TOTAL_BOOKINGS = 300
HISTORY_DAYS = 365

# Python weekday(): Monday = 0 ... Sunday = 6
WEEKDAY_WEIGHT = {0: 1, 1: 1, 2: 1, 3: 2, 4: 5, 5: 6, 6: 4}
MONTH_WEIGHT = {1: 2, 2: 2, 3: 2, 4: 4, 5: 5, 6: 2, 7: 2, 8: 2, 9: 2, 10: 4, 11: 2, 12: 5}


def delete_demo(cursor):
    cursor.execute("DELETE FROM bookings WHERE pickup_location = %s", (DEMO_MARKER,))
    print(f"Deleted {cursor.rowcount} demo bookings.")


def seed(cursor):
    cursor.execute("SELECT car_id, rent_per_day FROM cars")
    cars = cursor.fetchall()
    cursor.execute("SELECT user_id FROM users WHERE role = 'customer'")
    customers = [row["user_id"] for row in cursor.fetchall()]

    if not cars or not customers:
        print("You need at least one car and one customer account first.")
        return

    today = date.today()
    days = [today - timedelta(days=offset) for offset in range(8, HISTORY_DAYS)]
    weights = [WEEKDAY_WEIGHT[d.weekday()] * MONTH_WEIGHT[d.month] for d in days]

    busy = {car["car_id"]: [] for car in cars}
    created = 0
    attempts = 0

    while created < TOTAL_BOOKINGS and attempts < TOTAL_BOOKINGS * 20:
        attempts += 1
        car = random.choice(cars)
        start = random.choices(days, weights=weights, k=1)[0]
        length = random.choice([1, 2, 2, 3, 3, 4, 5])
        end = start + timedelta(days=length)

        # keep the same one-day buffer the real booking API uses
        if any(start <= b_end + timedelta(days=1) and end >= b_start - timedelta(days=1)
               for b_start, b_end in busy[car["car_id"]]):
            continue

        busy[car["car_id"]].append((start, end))
        cursor.execute(
            """
            INSERT INTO bookings
            (car_id, customer_id, pickup_location, pickup_date, return_date,
             total_days, rent_amount, booking_status, booking_date)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'completed', %s)
            """,
            (
                car["car_id"],
                random.choice(customers),
                DEMO_MARKER,
                start,
                end,
                length,
                float(car["rent_per_day"]) * length,
                start - timedelta(days=random.randint(1, 5)),
            ),
        )
        created += 1

    print(f"Inserted {created} demo bookings.")


def main():
    connection = get_db_connection()
    if connection is None:
        print("Database connection failed.")
        return

    cursor = connection.cursor(dictionary=True)
    try:
        if "--delete" in sys.argv:
            delete_demo(cursor)
        else:
            seed(cursor)
        connection.commit()
    except Exception as error:
        connection.rollback()
        print("Seeding failed:", error)
    finally:
        cursor.close()
        connection.close()


if __name__ == "__main__":
    main()
