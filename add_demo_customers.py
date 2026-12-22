
from db import get_db_connection
from werkzeug.security import generate_password_hash

DEMO_PASSWORD = "Demo@12345"
TOTAL_CUSTOMERS = 250


def add_demo_customers():
    connection = get_db_connection()

    if connection is None:
        print("Database connection failed!")
        return

    cursor = connection.cursor()
    inserted = 0
    skipped = 0

    try:
        password_hash = generate_password_hash(DEMO_PASSWORD)

        for i in range(1, TOTAL_CUSTOMERS + 1):
            name = f"Customer{i:03d}"
            email = f"customer{i:03d}@example.test"

            cursor.execute(
                "SELECT user_id FROM users WHERE email = %s",
                (email,)
            )

            if cursor.fetchone():
                skipped += 1
                continue

            cursor.execute(
                """
                INSERT INTO users
                (name, email, password, phone, role)
                VALUES (%s, %s, %s, NULL, 'customer')
                """,
                (name, email, password_hash)
            )

            inserted += 1

        connection.commit()

        print("\nDemo customer creation completed!")
        print("New accounts inserted:", inserted)
        print("Existing accounts skipped:", skipped)
        print("Total demo accounts:", inserted + skipped)
        print("Login password:", DEMO_PASSWORD)

    except Exception as error:
        connection.rollback()
        print("Error:", error)

    finally:
        cursor.close()
        connection.close()


if __name__ == "__main__":
    add_demo_customers()
