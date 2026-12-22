
from db import get_db_connection
from werkzeug.security import generate_password_hash

owners = [
    ("Chennai Owner", "chennaiowner@example.test"),
    ("Coimbatore Owner", "coimbatoreowner@example.test"),
    ("Trichy Owner", "trichyowner@example.test")
]

password_hash = generate_password_hash("Demo@12345")

connection = get_db_connection()

if connection is None:
    print("Database connection failed.")
    raise SystemExit

cursor = connection.cursor()

try:
    connection.start_transaction()

    for name, email in owners:
        cursor.execute(
            "SELECT user_id, role FROM users WHERE email = %s",
            (email,)
        )
        existing = cursor.fetchone()

        if existing:
            if existing[1] != "owner":
                raise Exception(f"{email} already exists with a different role.")

            print(f"Already exists: {name}, User ID: {existing[0]}")
            continue

        cursor.execute(
            """
            INSERT INTO users (name, email, password, phone, role)
            VALUES (%s, %s, %s, NULL, 'owner')
            """,
            (name, email, password_hash)
        )

        print(f"Created: {name}, User ID: {cursor.lastrowid}")

    connection.commit()
    print("\nOwner account creation completed.")

except Exception as e:
    connection.rollback()
    print("Error:", e)

finally:
    cursor.close()
    connection.close()
