
from flask import Flask, jsonify, request, g
from flask_cors import CORS
from db import get_db_connection
from pricing_model import predict_rental_price, get_ml_price_details
from demand_model import (
    refresh_demand_for_cars,
    build_demand_insights,
    train_demand_model,
    predict_car_demand
)
from ml_models import (
    predict_new_car_price,
    rank_cars_with_model,
    train_all_models
)
from werkzeug.security import generate_password_hash, check_password_hash
from datetime import datetime, date
import os
import re
import secrets
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired

app = Flask(__name__)
# Set INTELLIRENT_SECRET_KEY to a stable secret for persistent sessions.
# The generated fallback is suitable for local development only; restarting
# Flask invalidates tokens issued before the restart.
app.config["SECRET_KEY"] = os.environ.get("INTELLIRENT_SECRET_KEY") or secrets.token_hex(32)
# Only the React dev servers may call this API. Override with a comma-separated
# INTELLIRENT_ALLOWED_ORIGINS value when the frontend is deployed.
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "INTELLIRENT_ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]
CORS(app, origins=ALLOWED_ORIGINS, allow_headers=["Content-Type", "Authorization"])

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PAYMENT_METHODS = ("Cash", "UPI", "Bank Transfer")

# Locations must be Tamil Nadu districts (same list as the frontend suggestions).
TN_DISTRICTS = (
    "Ariyalur", "Chengalpattu", "Chennai", "Coimbatore", "Cuddalore", "Dharmapuri",
    "Dindigul", "Erode", "Kallakurichi", "Kanchipuram", "Kanyakumari", "Karur",
    "Krishnagiri", "Madurai", "Mayiladuthurai", "Nagapattinam", "Namakkal", "Nilgiris",
    "Perambalur", "Pudukkottai", "Ramanathapuram", "Ranipet", "Salem", "Sivaganga",
    "Tenkasi", "Thanjavur", "Theni", "Thoothukudi", "Tiruchirappalli", "Tirunelveli",
    "Tirupathur", "Tiruppur", "Tiruvallur", "Tiruvannamalai", "Tiruvarur", "Vellore",
    "Viluppuram", "Virudhunagar",
)
_DISTRICT_LOOKUP = {d.lower(): d for d in TN_DISTRICTS}


def normalize_district(value):
    """Return the canonical district name for a typed location, or None if invalid."""
    return _DISTRICT_LOOKUP.get(str(value or "").strip().lower())
MIN_PASSWORD_LENGTH = 9
PASSWORD_PATTERN = re.compile(r"^(?=.*[A-Za-z])(?=.*\d).+$")

TOKEN_SERIALIZER = URLSafeTimedSerializer(app.config["SECRET_KEY"], salt="intellirent-auth")
TOKEN_MAX_AGE_SECONDS = 12 * 60 * 60


@app.before_request
def enforce_api_privacy():
    """Require a valid signed token for every non-public API endpoint."""
    if not request.path.startswith("/api/") or request.method == "OPTIONS":
        return None

    # Unknown URL: let Flask answer with a normal 404 instead of 403.
    if request.endpoint is None:
        return None

    public_routes = {
        ("health", "GET"),
        ("register", "POST"),
        ("login", "POST"),
        ("get_cars", "GET"),
        ("search_cars", "GET"),
        ("get_car", "GET"),
        ("check_car_availability", "GET"),
        ("get_suggested_price", "GET"),
        ("get_public_reviews", "GET"),
    }
    if (request.endpoint, request.method) in public_routes:
        return None

    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return jsonify({"error": "Authentication required. Please log in."}), 401

    token = auth_header[7:].strip()
    if not token:
        return jsonify({"error": "Invalid authentication token"}), 401

    try:
        payload = TOKEN_SERIALIZER.loads(token, max_age=TOKEN_MAX_AGE_SECONDS)
        user_id = int(payload.get("user_id"))
        role = payload.get("role")
        if role not in ("owner", "customer"):
            raise BadSignature("Invalid account role")
    except SignatureExpired:
        return jsonify({"error": "Session expired. Please log in again."}), 401
    except (BadSignature, TypeError, ValueError, AttributeError):
        return jsonify({"error": "Invalid authentication token"}), 401

    g.current_user_id = user_id
    g.current_user_role = role

    role_requirements = {
        "add_car": "owner",
        "confirm_booking": "owner",
        "reject_booking": "owner",
        "get_owner_bookings": "owner",
        "update_manual_payment": "owner",
        "get_customer_bookings": "customer",
        "create_booking": "customer",
        "cancel_booking": "customer",
        "customer_preferences": "customer",
        "get_car_recommendations": "customer",
        "get_owner_suggested_prices": "owner",
        "get_owner_profile": "owner",
        "update_owner_profile": "owner",
        "get_owner_cars": "owner",
        "update_car": "owner",
        "delete_car": "owner",
        "submit_review": "customer",
        "apply_suggested_price": "owner",
        "get_demand_insights": "owner",
        "get_new_car_price_suggestion": "owner",
        "train_demand_model_api": "owner",
        "train_models_api": "owner",
        "get_customer_wishlist": "customer",
        "add_customer_wishlist": "customer",
        "remove_customer_wishlist": "customer",
    }
    required_role = role_requirements.get(request.endpoint)
    shared_authenticated_endpoints = {
        "get_notifications",
        "mark_notification_read",
        "get_analytics",
    }
    if required_role and role != required_role:
        return jsonify({"error": "You are not authorized to access this resource"}), 403
    if required_role is None and request.endpoint not in shared_authenticated_endpoints:
        # Fail closed: newly added private API routes must be explicitly assigned
        # a role or listed as intentionally shared between authenticated roles.
        return jsonify({"error": "This account is not authorized to access this resource"}), 403

    # Account IDs in URL paths must match the identity in the signed token.
    path_id_names = {
        "get_owner_bookings": "owner_id",
        "get_customer_bookings": "customer_id",
        "get_customer_wishlist": "customer_id",
        "update_manual_payment": "owner_id",
        "get_notifications": "user_id",
        "customer_preferences": "customer_id",
        "get_car_recommendations": "customer_id",
        "get_owner_suggested_prices": "owner_id",
        "get_owner_profile": "owner_id",
        "update_owner_profile": "owner_id",
        "get_owner_cars": "owner_id",
        "get_analytics": "user_id",
    }
    id_name = path_id_names.get(request.endpoint)
    if id_name:
        path_id = (request.view_args or {}).get(id_name)
        if path_id is None or int(path_id) != user_id:
            return jsonify({"error": "You can access only your own account data"}), 403

    # Retain existing request payload contracts, but reject forged account IDs.
    body_id_names = {
        "add_car": "owner_id",
        "create_booking": "customer_id",
        "cancel_booking": "customer_id",
        "submit_review": "customer_id",
        "update_car": "owner_id",
        "delete_car": "owner_id",
        "apply_suggested_price": "owner_id",
    }
    body_id_name = body_id_names.get(request.endpoint)
    if body_id_name:
        body = request.get_json(silent=True) or {}
        supplied_id = body.get(body_id_name)
        if supplied_id is None or str(supplied_id) != str(user_id):
            return jsonify({"error": "Account identity mismatch"}), 403

    return None


# AUTOMATICALLY UPDATE COMPLETED BOOKINGS
def update_completed_bookings():
    connection = get_db_connection()

    if connection is None:
        return

    cursor = connection.cursor()

    try:
        cursor.execute(
            """
            UPDATE bookings
            SET booking_status = 'completed'
            WHERE booking_status = 'confirmed'
            AND return_date < CURDATE()
            """
        )
        connection.commit()
    except Exception as e:
        print("Update Completed Bookings Error:", e)
        connection.rollback()
    finally:
        cursor.close()
        connection.close()


# HOME
@app.route("/")
def home():
    return jsonify({
        "message": "Welcome to IntelliRent Backend!",
        "status": "Running successfully"
    })


# HEALTH CHECK
@app.route("/api/health")
def health():
    return jsonify({
        "status": "success",
        "message": "IntelliRent API is working"
    })


# GET ALL CARS
@app.route("/api/cars")
def get_cars():
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """SELECT c.car_id, c.car_name, c.brand, c.model, c.car_type, c.fuel_type,
                      c.transmission, c.seating_capacity, c.location, c.rent_per_day,
                      c.availability_status, c.created_at,
                      COALESCE(ROUND(AVG(r.rating), 1), 0) AS average_rating,
                      COUNT(r.review_id) AS review_count
               FROM cars c LEFT JOIN reviews r ON r.car_id = c.car_id
               GROUP BY c.car_id, c.car_name, c.brand, c.model, c.car_type, c.fuel_type,
                        c.transmission, c.seating_capacity, c.location, c.rent_per_day,
                        c.availability_status, c.created_at"""
        )
        cars = cursor.fetchall()
        return jsonify(cars)

    finally:
        cursor.close()
        connection.close()


# SEARCH CARS: availability + optional filters + safe sorting
@app.route("/api/cars/search", methods=["GET"])
def search_cars():
    location = (request.args.get("location") or "").strip()
    pickup_date = request.args.get("pickup_date")
    return_date = request.args.get("return_date")
    if not pickup_date or not return_date:
        return jsonify({"error": "Pickup date and return date are required"}), 400
    try:
        start_date = datetime.strptime(pickup_date, "%Y-%m-%d").date()
        end_date = datetime.strptime(return_date, "%Y-%m-%d").date()
    except ValueError:
        return jsonify({"error": "Invalid date format. Use YYYY-MM-DD"}), 400
    if end_date <= start_date:
        return jsonify({"error": "Return date must be after pickup date"}), 400

    car_type = (request.args.get("car_type") or "").strip()
    fuel_type = (request.args.get("fuel_type") or "").strip()
    transmission = (request.args.get("transmission") or "").strip()
    seats = (request.args.get("seating_capacity") or "").strip()
    min_price = request.args.get("min_price", type=float)
    max_price = request.args.get("max_price", type=float)
    sort = (request.args.get("sort") or "price_low").strip()
    sort_options = {
        "price_low": "c.rent_per_day ASC", "price_high": "c.rent_per_day DESC",
        "rating": "average_rating DESC, review_count DESC",
        "newest": "c.created_at DESC",
    }
    if min_price is not None and min_price < 0 or max_price is not None and max_price < 0:
        return jsonify({"error": "Price filters cannot be negative"}), 400
    if min_price is not None and max_price is not None and min_price > max_price:
        return jsonify({"error": "Minimum price cannot exceed maximum price"}), 400
    if seats:
        try:
            seats = int(seats)
            if seats < 1: raise ValueError()
        except ValueError:
            return jsonify({"error": "Invalid seating capacity"}), 400

    connection = get_db_connection()
    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500
    cursor = connection.cursor(dictionary=True)
    try:
        params = [end_date, start_date]
        filters = []
        if location:
            escaped = location.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            filters.append("LOWER(c.location) LIKE %s")
            params.append(f"%{escaped}%")
        for column, value in (("c.car_type", car_type), ("c.fuel_type", fuel_type), ("c.transmission", transmission)):
            if value:
                filters.append(f"LOWER({column}) = LOWER(%s)")
                params.append(value)
        if seats:
            filters.append("c.seating_capacity >= %s")
            params.append(seats)
        if min_price is not None:
            filters.append("c.rent_per_day >= %s")
            params.append(min_price)
        if max_price is not None:
            filters.append("c.rent_per_day <= %s")
            params.append(max_price)
        extra = (" AND " + " AND ".join(filters)) if filters else ""
        cursor.execute(
            f"""SELECT c.car_id, c.car_name, c.brand, c.model, c.car_type, c.fuel_type,
                       c.transmission, c.seating_capacity, c.location, c.rent_per_day,
                       c.availability_status, c.created_at,
                       COALESCE(ROUND(AVG(r.rating), 1), 0) AS average_rating,
                       COUNT(r.review_id) AS review_count
                FROM cars c LEFT JOIN reviews r ON r.car_id = c.car_id
                WHERE c.availability_status = 'available'
                  AND NOT EXISTS (SELECT 1 FROM bookings b
                    WHERE b.car_id = c.car_id AND b.booking_status IN ('pending', 'confirmed')
                      AND %s <= DATE_ADD(b.return_date, INTERVAL 1 DAY)
                      AND %s >= DATE_SUB(b.pickup_date, INTERVAL 1 DAY))
                  {extra}
                GROUP BY c.car_id, c.car_name, c.brand, c.model, c.car_type, c.fuel_type,
                         c.transmission, c.seating_capacity, c.location, c.rent_per_day,
                         c.availability_status, c.created_at
                ORDER BY {sort_options.get(sort, sort_options['price_low'])}""", tuple(params))
        return jsonify(cursor.fetchall())
    except Exception as e:
        print("Search Cars Error:", e)
        return jsonify({"error": "Could not search cars"}), 500
    finally:
        cursor.close()
        connection.close()


# GET SINGLE CAR
@app.route("/api/cars/<int:car_id>")
def get_car(car_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """SELECT c.car_id, c.car_name, c.brand, c.model, c.car_type, c.fuel_type,
                      c.transmission, c.seating_capacity, c.location, c.rent_per_day,
                      c.availability_status, c.created_at,
                      COALESCE(ROUND(AVG(r.rating), 1), 0) AS average_rating,
                      COUNT(r.review_id) AS review_count
               FROM cars c LEFT JOIN reviews r ON r.car_id = c.car_id
               WHERE c.car_id = %s
               GROUP BY c.car_id, c.car_name, c.brand, c.model, c.car_type, c.fuel_type,
                        c.transmission, c.seating_capacity, c.location, c.rent_per_day,
                        c.availability_status, c.created_at""",
            (car_id,)
        )

        car = cursor.fetchone()

        if car is None:
            return jsonify({"message": "Car not found"}), 404

        return jsonify(car)

    finally:
        cursor.close()
        connection.close()


# CUSTOMER WISHLIST
@app.route("/api/wishlist/<int:customer_id>", methods=["GET"])
def get_customer_wishlist(customer_id):
    connection = get_db_connection()
    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500
    cursor = connection.cursor(dictionary=True)
    try:
        cursor.execute(
            """SELECT c.car_id, c.car_name, c.brand, c.model, c.car_type, c.fuel_type,
                      c.transmission, c.seating_capacity, c.location, c.rent_per_day,
                      c.availability_status, c.created_at, w.created_at AS wishlisted_at,
                      COALESCE(ROUND(AVG(r.rating), 1), 0) AS average_rating,
                      COUNT(DISTINCT r.review_id) AS review_count
               FROM wishlists w JOIN cars c ON c.car_id = w.car_id
               LEFT JOIN reviews r ON r.car_id = c.car_id
               WHERE w.customer_id = %s
               GROUP BY c.car_id, c.car_name, c.brand, c.model, c.car_type, c.fuel_type,
                        c.transmission, c.seating_capacity, c.location, c.rent_per_day,
                        c.availability_status, c.created_at, w.created_at
               ORDER BY w.created_at DESC""", (customer_id,))
        return jsonify(cursor.fetchall())
    except Exception as e:
        print("Get Wishlist Error:", e)
        return jsonify({"error": "Unable to load wishlist. Please run the wishlist SQL setup."}), 500
    finally:
        cursor.close()
        connection.close()


@app.route("/api/wishlist/<int:car_id>", methods=["POST"])
def add_customer_wishlist(car_id):
    data = request.get_json(silent=True) or {}
    customer_id = g.current_user_id
    connection = get_db_connection()
    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500
    cursor = connection.cursor()
    try:
        cursor.execute("INSERT IGNORE INTO wishlists (customer_id, car_id) VALUES (%s, %s)", (customer_id, car_id))
        connection.commit()
        return jsonify({"message": "Car added to wishlist", "car_id": car_id}), 200
    except Exception as e:
        connection.rollback()
        print("Add Wishlist Error:", e)
        return jsonify({"error": "Unable to add car to wishlist"}), 500
    finally:
        cursor.close()
        connection.close()


@app.route("/api/wishlist/<int:car_id>", methods=["DELETE"])
def remove_customer_wishlist(car_id):
    customer_id = g.current_user_id
    connection = get_db_connection()
    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500
    cursor = connection.cursor()
    try:
        cursor.execute("DELETE FROM wishlists WHERE customer_id = %s AND car_id = %s", (customer_id, car_id))
        connection.commit()
        return jsonify({"message": "Car removed from wishlist", "car_id": car_id})
    except Exception as e:
        connection.rollback()
        print("Remove Wishlist Error:", e)
        return jsonify({"error": "Unable to remove car from wishlist"}), 500
    finally:
        cursor.close()
        connection.close()


# USER REGISTRATION
@app.route("/api/register", methods=["POST"])
def register():
    data = request.get_json() or {}

    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower() or None
    phone = (data.get("phone") or "").strip()
    password = data.get("password")
    role = data.get("role")

    if not name or not phone or not password or not role:
        return jsonify({
            "error": "Name, mobile number, password and role are required"
        }), 400

    if not phone.isdigit() or len(phone) != 10:
        return jsonify({
            "error": "Please enter a valid 10-digit mobile number"
        }), 400

    if role not in ["owner", "customer"]:
        return jsonify({"error": "Invalid role"}), 400

    if not isinstance(password, str) or len(password) < MIN_PASSWORD_LENGTH:
        return jsonify({
        "error": "Password must be more than 8 characters"
    }), 400

    if not PASSWORD_PATTERN.match(password):
        return jsonify({
        "error": "Password must contain at least one alphabet and one number"
    }), 400

    if email and not EMAIL_PATTERN.match(email):
        return jsonify({"error": "Please enter a valid email address"}), 400

    hashed_password = generate_password_hash(password)

    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor()

    try:
        cursor.execute(
            """
            INSERT INTO users (name, email, password, phone, role)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (name, email, hashed_password, phone, role)
        )

        connection.commit()

        return jsonify({
            "message": "Registration successful",
            "user_id": cursor.lastrowid
        }), 201

    except Exception:
        connection.rollback()
        return jsonify({
            "error": "This mobile number or email may already be registered"
        }), 409

    finally:
        cursor.close()
        connection.close()


# USER LOGIN
@app.route("/api/login", methods=["POST"])
def login():
    data = request.get_json() or {}

    identifier = (
        data.get("identifier")
        or data.get("email")
        or data.get("phone")
        or ""
    ).strip()

    password = data.get("password")

    if not identifier or not password:
        return jsonify({
            "error": "Mobile number/email and password are required"
        }), 400

    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT * FROM users
            WHERE email = %s OR phone = %s
            """,
            (identifier.lower(), identifier)
        )

        user = cursor.fetchone()

        if user is None:
            return jsonify({
                "error": "Invalid mobile number/email or password"
            }), 401

        if not check_password_hash(user["password"], password):
            return jsonify({
                "error": "Invalid mobile number/email or password"
            }), 401

        auth_token = TOKEN_SERIALIZER.dumps({
            "user_id": int(user["user_id"]),
            "role": user["role"]
        })

        return jsonify({
            "message": "Login successful",
            "token": auth_token,
            "user": {
                "user_id": user["user_id"],
                "name": user["name"],
                "email": user["email"],
                "phone": user["phone"],
                "role": user["role"]
            }
        }), 200

    finally:
        cursor.close()
        connection.close()


# OWNER ADD CAR
@app.route("/api/cars", methods=["POST"])
def add_car():
    data = request.get_json()

    if not data:
        return jsonify({"error": "Please provide car details"}), 400

    owner_id = data.get("owner_id")
    car_name = data.get("car_name")
    registration_number = data.get("registration_number")
    rent_per_day = data.get("rent_per_day")

    if not all([owner_id, car_name, registration_number, rent_per_day]):
        return jsonify({"error": "Please fill all required fields"}), 400

    try:
        owner_id = int(owner_id)
        rent_per_day = float(rent_per_day)

        if rent_per_day <= 0:
            return jsonify({"error": "Rent must be greater than zero"}), 400

    except (ValueError, TypeError):
        return jsonify({"error": "Invalid owner ID or rent amount"}), 400

    car_location = normalize_district(data.get("location"))
    if car_location is None:
        return jsonify({"error": "Please select a valid Tamil Nadu district as the car location"}), 400

    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT user_id FROM users
            WHERE user_id = %s AND role = 'owner'
            """,
            (owner_id,)
        )

        owner = cursor.fetchone()

        if owner is None:
            return jsonify({"error": "Owner not found"}), 404

        cursor.execute(
            """
            INSERT INTO cars
            (owner_id, car_name, brand, model, car_type,
             registration_number, fuel_type, transmission,
             seating_capacity, location, rent_per_day, base_rent_per_day)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                owner_id,
                car_name,
                data.get("brand"),
                data.get("model"),
                data.get("car_type"),
                registration_number,
                data.get("fuel_type"),
                data.get("transmission"),
                data.get("seating_capacity"),
                car_location,
                rent_per_day,
                rent_per_day
            )
        )

        new_car_id = cursor.lastrowid
        refresh_demand_for_cars(cursor, [new_car_id])
        connection.commit()

        return jsonify({
            "message": "Car registered successfully",
            "car_id": new_car_id
        }), 201

    except Exception as e:
        print("Add Car Error:", e)
        connection.rollback()
        return jsonify({
            "error": "Could not register car. Check the registration number."
        }), 400

    finally:
        cursor.close()
        connection.close()




# PAYMENT TABLE CHECK (uses the payments table created in MySQL Workbench)
def ensure_payment_table(cursor):
    cursor.execute("SHOW TABLES LIKE 'payments'")
    if cursor.fetchone() is None:
        raise RuntimeError("The payments table is missing. Create it in intellirent_db first.")

# CREATE BOOKING
@app.route("/api/bookings", methods=["POST"])
def create_booking():
    data = request.get_json()

    if not data:
        return jsonify({"error": "Please provide booking details"}), 400

    customer_id = data.get("customer_id")
    car_id = data.get("car_id")
    pickup_location = data.get("pickup_location")
    pickup_date = data.get("pickup_date")
    return_date = data.get("return_date")
    # The customer chooses how they will pay while booking. The owner only
    # confirms later that the payment was received.
    payment_method = (data.get("payment_method") or "").strip()

    if not all([customer_id, car_id, pickup_location, pickup_date, return_date]):
        return jsonify({"error": "Please fill all required fields"}), 400

    if payment_method not in PAYMENT_METHODS:
        return jsonify({"error": "Please choose Cash, UPI or Bank Transfer as the payment method"}), 400

    try:
        customer_id = int(customer_id)
        car_id = int(car_id)

        start_date = datetime.strptime(pickup_date, "%Y-%m-%d").date()
        end_date = datetime.strptime(return_date, "%Y-%m-%d").date()

        total_days = (end_date - start_date).days

        if total_days <= 0:
            return jsonify({
                "error": "Return date must be after pickup date"
            }), 400

        if start_date < date.today():
            return jsonify({
                "error": "Pickup date cannot be in the past"
            }), 400

    except (ValueError, TypeError):
        return jsonify({
            "error": "Invalid customer ID, car ID or date format"
        }), 400

    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        ensure_payment_table(cursor)
        cursor.execute(
            """
            SELECT user_id FROM users
            WHERE user_id = %s AND role = 'customer'
            """,
            (customer_id,)
        )

        customer = cursor.fetchone()

        if customer is None:
            return jsonify({"error": "Customer not found"}), 404

        cursor.execute(
            """
            SELECT car_id, car_name, owner_id, rent_per_day, availability_status
            FROM cars
            WHERE car_id = %s
            FOR UPDATE
            """,
            (car_id,)
        )

        car = cursor.fetchone()

        if car is None or car["availability_status"] != "available":
            return jsonify({"error": "Car is not available"}), 404

        # Check existing bookings and keep a one-day buffer
        # between consecutive bookings for cleaning and inspection.
        cursor.execute(
            """
            SELECT booking_id FROM bookings
            WHERE car_id = %s
            AND booking_status IN ('pending', 'confirmed')
            AND %s <= DATE_ADD(return_date, INTERVAL 1 DAY)
            AND %s >= DATE_SUB(pickup_date, INTERVAL 1 DAY)
            LIMIT 1
            """,
            (car_id, start_date, end_date)
        )

        if cursor.fetchone():
            return jsonify({
                "error": "Car is already booked for these dates"
            }), 409

        rent_amount = float(car["rent_per_day"]) * total_days

        cursor.execute(
            """
            INSERT INTO bookings
            (car_id, customer_id, pickup_location, pickup_date,
             return_date, total_days, rent_amount, booking_status)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'pending')
            """,
            (
                car_id,
                customer_id,
                pickup_location,
                start_date,
                end_date,
                total_days,
                rent_amount
            )
        )

        booking_id = cursor.lastrowid

        cursor.execute(
            """
            INSERT INTO payments
                (booking_id, customer_id, owner_id, amount, payment_method, payment_status)
            VALUES (%s, %s, %s, %s, %s, 'Pending')
            """,
            (booking_id, customer_id, car["owner_id"], rent_amount, payment_method)
        )

        cursor.execute(
            """
            INSERT INTO notifications (user_id, booking_id, message)
            VALUES (%s, %s, %s)
            """,
            (
                car["owner_id"],
                booking_id,
                f"New booking request received for {car['car_name']} "
                f"({start_date} to {end_date})"
            )
        )

        refresh_demand_for_cars(cursor, [car_id])
        connection.commit()

        return jsonify({
            "message": "Booking request submitted successfully",
            "booking_id": booking_id,
            "total_days": total_days,
            "rent_amount": rent_amount,
            "booking_status": "pending"
        }), 201

    except Exception as e:
        print("Create Booking Error:", e)
        connection.rollback()
        return jsonify({"error": "Could not create booking"}), 500

    finally:
        cursor.close()
        connection.close()


# CONFIRM BOOKING
@app.route("/api/bookings/<int:booking_id>/confirm", methods=["PUT"])
def confirm_booking(booking_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT b.booking_id, b.customer_id, b.booking_status,
                   c.owner_id
            FROM bookings b
            JOIN cars c ON b.car_id = c.car_id
            WHERE b.booking_id = %s
            """,
            (booking_id,)
        )

        booking = cursor.fetchone()

        if booking is None:
            return jsonify({"error": "Booking not found"}), 404

        if int(booking["owner_id"]) != int(g.current_user_id):
            return jsonify({"error": "You are not authorized to manage this booking"}), 403

        if booking["booking_status"] != "pending":
            return jsonify({
                "error": "Only pending bookings can be confirmed"
            }), 400

        cursor.execute(
            """
            UPDATE bookings
            SET booking_status = 'confirmed'
            WHERE booking_id = %s
            """,
            (booking_id,)
        )

        cursor.execute(
            """
            INSERT INTO notifications (user_id, booking_id, message)
            VALUES (%s, %s, %s)
            """,
            (
                booking["customer_id"],
                booking_id,
                f"Your booking #{booking_id} has been confirmed by the owner."
            )
        )

        connection.commit()

        return jsonify({
            "message": "Booking confirmed successfully",
            "booking_id": booking_id,
            "booking_status": "confirmed"
        }), 200

    except Exception as e:
        print("Confirm Booking Error:", e)
        connection.rollback()
        return jsonify({"error": "Could not confirm booking"}), 500

    finally:
        cursor.close()
        connection.close()


# REJECT BOOKING
@app.route("/api/bookings/<int:booking_id>/reject", methods=["PUT"])
def reject_booking(booking_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT b.booking_id, b.customer_id, b.booking_status, c.owner_id
            FROM bookings b
            JOIN cars c ON b.car_id = c.car_id
            WHERE b.booking_id = %s
            """,
            (booking_id,)
        )

        booking = cursor.fetchone()

        if booking is None:
            return jsonify({"error": "Booking not found"}), 404

        if int(booking["owner_id"]) != int(g.current_user_id):
            return jsonify({"error": "You are not authorized to manage this booking"}), 403

        if booking["booking_status"] != "pending":
            return jsonify({
                "error": "Only pending bookings can be rejected"
            }), 400

        cursor.execute(
            """
            UPDATE bookings
            SET booking_status = 'rejected'
            WHERE booking_id = %s
            """,
            (booking_id,)
        )

        cursor.execute(
            """
            INSERT INTO notifications (user_id, booking_id, message)
            VALUES (%s, %s, %s)
            """,
            (
                booking["customer_id"],
                booking_id,
                f"Your booking #{booking_id} has been rejected by the owner."
            )
        )

        connection.commit()

        return jsonify({
            "message": "Booking rejected successfully",
            "booking_id": booking_id,
            "booking_status": "rejected"
        }), 200

    except Exception as e:
        print("Reject Booking Error:", e)
        connection.rollback()
        return jsonify({"error": "Could not reject booking"}), 500

    finally:
        cursor.close()
        connection.close()


# OWNER BOOKING HISTORY
@app.route("/api/owner/<int:owner_id>/bookings", methods=["GET"])
def get_owner_bookings(owner_id):
    update_completed_bookings()
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT user_id FROM users
            WHERE user_id = %s AND role = 'owner'
            """,
            (owner_id,)
        )

        owner = cursor.fetchone()

        if owner is None:
            return jsonify({"error": "Owner not found"}), 404

        ensure_payment_table(cursor)
        cursor.execute(
            """
            SELECT
                b.booking_id,
                b.customer_id,
                u.name AS customer_name,
                u.phone AS customer_phone,
                c.car_name,
                b.pickup_location,
                b.pickup_date,
                b.return_date,
                b.total_days,
                b.rent_amount,
                b.booking_status,
                c.registration_number,
                CASE
                    WHEN b.booking_status IN ('cancelled', 'rejected') THEN 'Cancelled'
                    ELSE COALESCE(p.payment_status, 'Pending')
                END AS payment_status,
                p.payment_method,
                p.paid_at
            FROM bookings b
            JOIN cars c ON b.car_id = c.car_id
            JOIN users u ON b.customer_id = u.user_id
            LEFT JOIN payments p ON p.booking_id = b.booking_id
            WHERE c.owner_id = %s
            ORDER BY b.booking_date DESC
            """,
            (owner_id,)
        )

        bookings = cursor.fetchall()

        return jsonify({
            "message": "Owner bookings retrieved successfully",
            "total_bookings": len(bookings),
            "bookings": bookings
        }), 200

    except Exception as e:
        print("Owner Booking Error:", e)
        return jsonify({"error": "Could not retrieve bookings"}), 500

    finally:
        cursor.close()
        connection.close()


# CUSTOMER BOOKING HISTORY
# Includes owner details and car registration number
@app.route("/api/customer/<int:customer_id>/bookings", methods=["GET"])
def get_customer_bookings(customer_id):
    # Refresh completed booking statuses whenever the customer opens My Bookings.
    update_completed_bookings()
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT user_id FROM users
            WHERE user_id = %s AND role = 'customer'
            """,
            (customer_id,)
        )

        customer = cursor.fetchone()

        if customer is None:
            return jsonify({"error": "Customer not found"}), 404

        ensure_payment_table(cursor)
        cursor.execute(
            """
            SELECT
                b.booking_id,
                c.car_name,
                c.brand,
                c.location AS car_location,
                c.registration_number,
                u.name AS owner_name,
                u.phone AS owner_phone,
                b.pickup_location,
                b.pickup_date,
                b.return_date,
                b.total_days,
                b.rent_amount,
                b.booking_status,
                r.review_id,
                r.rating AS review_rating,
                r.comments AS review_comments,
                CASE
                    WHEN b.booking_status IN ('cancelled', 'rejected') THEN 'Cancelled'
                    ELSE COALESCE(p.payment_status, 'Pending')
                END AS payment_status,
                p.payment_method,
                p.paid_at
            FROM bookings b
            JOIN cars c ON b.car_id = c.car_id
            JOIN users u ON c.owner_id = u.user_id
            LEFT JOIN reviews r ON r.booking_id = b.booking_id
            LEFT JOIN payments p ON p.booking_id = b.booking_id
            WHERE b.customer_id = %s
            ORDER BY b.booking_date DESC
            """,
            (customer_id,)
        )

        bookings = cursor.fetchall()

        return jsonify({
            "message": "Customer bookings retrieved successfully",
            "total_bookings": len(bookings),
            "bookings": bookings
        }), 200

    except Exception as e:
        print("Customer Booking Error:", e)
        return jsonify({"error": "Could not retrieve bookings"}), 500

    finally:
        cursor.close()
        connection.close()


# OWNER RECORDS A MANUAL PAYMENT AFTER RECEIVING CASH / UPI / BANK TRANSFER
@app.route("/api/owner/<int:owner_id>/payments/<int:booking_id>", methods=["PUT"])
def update_manual_payment(owner_id, booking_id):
    # The owner does not pick a method any more: the method the customer
    # selected at booking time is kept, and the owner only confirms "Paid".
    connection = get_db_connection()
    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500
    cursor = connection.cursor(dictionary=True)
    try:
        ensure_payment_table(cursor)
        cursor.execute("""
            SELECT b.booking_id, b.customer_id, b.rent_amount, b.booking_status, c.owner_id,
                   p.payment_status, p.payment_method
            FROM bookings b JOIN cars c ON b.car_id = c.car_id
            LEFT JOIN payments p ON p.booking_id = b.booking_id
            WHERE b.booking_id = %s AND c.owner_id = %s
        """, (booking_id, owner_id))
        booking = cursor.fetchone()
        if not booking:
            return jsonify({"error": "Booking not found for this owner"}), 404
        if booking["booking_status"] not in ("confirmed", "completed"):
            return jsonify({"error": "Payment can be recorded only for confirmed or completed bookings"}), 400
        if booking.get("payment_status") == "Paid":
            return jsonify({"error": "Payment has already been confirmed for this booking"}), 409
        # Older bookings made before method selection existed default to Cash.
        method = booking.get("payment_method")
        if method not in PAYMENT_METHODS:
            method = "Cash"
        cursor.execute("""
            INSERT INTO payments
                (booking_id, customer_id, owner_id, amount, payment_method, payment_status, paid_at)
            VALUES (%s, %s, %s, %s, %s, 'Paid', NOW())
            ON DUPLICATE KEY UPDATE
                customer_id = VALUES(customer_id),
                owner_id = VALUES(owner_id),
                amount = VALUES(amount),
                payment_method = VALUES(payment_method),
                payment_status = 'Paid',
                paid_at = NOW()
        """, (booking_id, booking["customer_id"], owner_id, booking["rent_amount"], method))
        cursor.execute("""
            INSERT INTO notifications (user_id, booking_id, message)
            SELECT customer_id, booking_id, %s FROM bookings WHERE booking_id = %s
        """, (f"Payment for booking #{booking_id} has been confirmed by the owner.", booking_id))
        connection.commit()
        return jsonify({"message": "Payment marked as paid successfully", "booking_id": booking_id, "payment_status": "Paid", "payment_method": method}), 200
    except Exception as e:
        print("Manual Payment Update Error:", e)
        connection.rollback()
        return jsonify({"error": "Could not update payment"}), 500
    finally:
        cursor.close()
        connection.close()


# GET NOTIFICATIONS
@app.route("/api/notifications/<int:user_id>", methods=["GET"])
def get_notifications(user_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT notification_id, booking_id, message,
                   is_read, created_at
            FROM notifications
            WHERE user_id = %s
            ORDER BY created_at DESC
            """,
            (user_id,)
        )

        notifications = cursor.fetchall()

        return jsonify({
            "message": "Notifications retrieved successfully",
            "total_notifications": len(notifications),
            "notifications": notifications
        }), 200

    except Exception as e:
        print("Notification Error:", e)
        return jsonify({"error": "Could not retrieve notifications"}), 500

    finally:
        cursor.close()
        connection.close()


# MARK NOTIFICATION AS READ
@app.route("/api/notifications/<int:notification_id>/read", methods=["PUT"])
def mark_notification_read(notification_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT notification_id, is_read
            FROM notifications
            WHERE notification_id = %s AND user_id = %s
            """,
            (notification_id, g.current_user_id)
        )

        notification = cursor.fetchone()

        if notification is None:
            return jsonify({"error": "Notification not found"}), 404

        cursor.execute(
            """
            UPDATE notifications
            SET is_read = 1
            WHERE notification_id = %s AND user_id = %s
            """,
            (notification_id, g.current_user_id)
        )

        connection.commit()

        return jsonify({
            "message": "Notification marked as read",
            "notification_id": notification_id,
            "is_read": 1
        }), 200

    except Exception as e:
        print("Mark Notification Error:", e)
        connection.rollback()
        return jsonify({"error": "Could not update notification"}), 500

    finally:
        cursor.close()
        connection.close()


# CANCEL BOOKING
@app.route("/api/bookings/<int:booking_id>/cancel", methods=["PUT"])
def cancel_booking(booking_id):
    data = request.get_json(silent=True) or {}
    customer_id = data.get("customer_id")

    if not customer_id:
        return jsonify({"error": "Customer ID is required"}), 400

    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT b.booking_id, b.customer_id, b.booking_status,
                   c.owner_id, p.payment_status
            FROM bookings b
            JOIN cars c ON b.car_id = c.car_id
            LEFT JOIN payments p ON p.booking_id = b.booking_id
            WHERE b.booking_id = %s
            """,
            (booking_id,)
        )

        booking = cursor.fetchone()

        if booking is None:
            return jsonify({"error": "Booking not found"}), 404

        if int(booking["customer_id"]) != int(customer_id):
            return jsonify({
                "error": "This booking does not belong to you"
            }), 403

        if booking["booking_status"] not in ("pending", "confirmed"):
            return jsonify({
                "error": "Only pending or confirmed bookings can be cancelled"
            }), 400

        if booking.get("payment_status") == "Paid":
            return jsonify({
                "error": "This booking is already paid and cannot be cancelled online. Please contact the owner for a refund."
            }), 409

        cursor.execute(
            """
            UPDATE bookings
            SET booking_status = 'cancelled'
            WHERE booking_id = %s
            """,
            (booking_id,)
        )

        cursor.execute(
            """
            INSERT INTO notifications (user_id, booking_id, message)
            VALUES (%s, %s, %s)
            """,
            (
                booking["owner_id"],
                booking_id,
                f"Customer cancelled booking #{booking_id}."
            )
        )

        connection.commit()

        return jsonify({
            "message": "Booking cancelled successfully",
            "booking_id": booking_id,
            "booking_status": "cancelled"
        }), 200

    except Exception as e:
        print("Cancel Booking Error:", e)
        connection.rollback()
        return jsonify({"error": "Could not cancel booking"}), 500

    finally:
        cursor.close()
        connection.close()


# CUSTOMER PREFERENCES
@app.route("/api/customer/<int:customer_id>/preferences", methods=["GET", "POST"])
def customer_preferences(customer_id):
    connection = get_db_connection()
    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)
    try:
        cursor.execute("SELECT user_id FROM users WHERE user_id = %s AND role = 'customer'", (customer_id,))
        customer = cursor.fetchone()
        if customer is None:
            return jsonify({"error": "Customer account not found"}), 404

        if request.method == "GET":
            cursor.execute(
                """SELECT preference_id, preferred_car_type, preferred_fuel_type,
                          budget_per_day, preferred_location
                   FROM customer_preferences
                   WHERE customer_id = %s
                   ORDER BY preference_id DESC LIMIT 1""",
                (customer_id,)
            )
            preferences = cursor.fetchone()
            if preferences is None:
                return jsonify({"error": "Customer preferences not found"}), 404
            return jsonify({"preferences": preferences}), 200

        data = request.get_json(silent=True) or {}
        car_type = (data.get("preferred_car_type") or "").strip()
        fuel_type = (data.get("preferred_fuel_type") or "").strip()
        location = (data.get("preferred_location") or "").strip()
        try:
            budget = float(data.get("budget_per_day"))
        except (TypeError, ValueError):
            budget = 0
        if not car_type or not fuel_type or not location or budget <= 0:
            return jsonify({"error": "Please provide all preferences and a valid daily budget"}), 400
        location = normalize_district(location)
        if location is None:
            return jsonify({"error": "Please select a valid Tamil Nadu district as your preferred location"}), 400

        cursor.execute(
            "SELECT preference_id FROM customer_preferences WHERE customer_id = %s ORDER BY preference_id DESC LIMIT 1",
            (customer_id,)
        )
        existing = cursor.fetchone()
        if existing:
            cursor.execute(
                """UPDATE customer_preferences
                   SET preferred_car_type = %s, preferred_fuel_type = %s,
                       budget_per_day = %s, preferred_location = %s
                   WHERE preference_id = %s""",
                (car_type, fuel_type, budget, location, existing["preference_id"])
            )
        else:
            cursor.execute(
                """INSERT INTO customer_preferences
                   (customer_id, preferred_car_type, preferred_fuel_type, budget_per_day, preferred_location)
                   VALUES (%s, %s, %s, %s, %s)""",
                (customer_id, car_type, fuel_type, budget, location)
            )
        connection.commit()
        return jsonify({"message": "Customer preferences saved successfully"}), 200

    except Exception as e:
        print("Customer Preferences Error:", e)
        connection.rollback()
        return jsonify({"error": "Could not save or retrieve customer preferences"}), 500
    finally:
        cursor.close()
        connection.close()


# INTELLIGENT CAR RECOMMENDATIONS
@app.route("/api/recommendations/<int:customer_id>", methods=["GET"])
def get_car_recommendations(customer_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT preferred_car_type,
                   preferred_fuel_type,
                   budget_per_day,
                   preferred_location
            FROM customer_preferences
            WHERE customer_id = %s
            ORDER BY preference_id DESC
            LIMIT 1
            """,
            (customer_id,)
        )

        preferences = cursor.fetchone()

        if preferences is None:
            return jsonify({
                "error": "Customer preferences not found"
            }), 404

        cursor.execute(
            """
            SELECT car_id, car_name, brand, car_type,
                   fuel_type, location, rent_per_day
            FROM cars
            WHERE availability_status = 'available'
            """
        )

        cars = cursor.fetchall()
        ranked_cars = []

        for car in cars:
            score = 0
            reasons = []

            if (
                car["car_type"]
                and preferences["preferred_car_type"]
                and car["car_type"].lower() == preferences["preferred_car_type"].lower()
            ):
                score += 40
                reasons.append("Preferred car type")

            if (
                car["fuel_type"]
                and preferences["preferred_fuel_type"]
                and car["fuel_type"].lower() == preferences["preferred_fuel_type"].lower()
            ):
                score += 25
                reasons.append("Preferred fuel type")

            if (
                car["location"]
                and preferences["preferred_location"]
                and car["location"].lower() == preferences["preferred_location"].lower()
            ):
                score += 25
                reasons.append("Preferred location")

            if car["rent_per_day"] <= preferences["budget_per_day"]:
                score += 10
                reasons.append("Within budget")

            car["recommendation_score"] = score
            car["match_reasons"] = reasons
            ranked_cars.append(car)

        # Trained model: learns from past bookings which cars customers pick.
        # When there is not enough booking history it returns None and the
        # rule-based score above is used instead.
        recommendation_method = "Rule-Based Scoring"
        ml_scores = rank_cars_with_model(cursor, preferences, ranked_cars)

        if ml_scores:
            top_score = max(ml_scores.values())
            for car in ranked_cars:
                score = ml_scores.get(car["car_id"], 0.0)
                car["rule_score"] = car["recommendation_score"]
                car["ml_score"] = round(score * 100, 1)
                # Relative match: the best car for this customer is 100%.
                car["recommendation_score"] = (
                    round(score / top_score * 100) if top_score > 0
                    else car["rule_score"]
                )
            recommendation_method = "ML Random Forest"

        ranked_cars.sort(
            key=lambda car: (
                -car["recommendation_score"],
                car["rent_per_day"]
            )
        )

        return jsonify({
            "message": "Ranked recommendations retrieved successfully",
            "customer_id": customer_id,
            "recommendation_method": recommendation_method,
            "total_recommendations": len(ranked_cars[:5]),
            "recommendations": ranked_cars[:5]
        }), 200

    except Exception as e:
        print("Recommendation Error:", e)
        return jsonify({
            "error": "Could not retrieve recommendations"
        }), 500

    finally:
        cursor.close()
        connection.close()


# SUGGESTED PRICE FOR A CAR

@app.route("/api/cars/<int:car_id>/suggested-price", methods=["GET"])
def get_suggested_price(car_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({
            "status": "error",
            "message": "Database connection failed"
        }), 500

    cursor = connection.cursor(dictionary=True)

    try:
        refresh_demand_for_cars(cursor, [car_id])
        connection.commit()

        query = """
            SELECT
                c.car_id,
                c.car_name,
                c.rent_per_day,
                COALESCE(c.base_rent_per_day, c.rent_per_day) AS base_price,
                d.demand_level,
                d.booking_count,
                d.season
            FROM cars c
            LEFT JOIN car_demand d ON c.car_id = d.car_id
            WHERE c.car_id = %s
        """

        cursor.execute(query, (car_id,))
        car = cursor.fetchone()

        if car is None:
            return jsonify({
                "status": "error",
                "message": "Car not found"
            }), 404

        base_price = float(car["base_price"])
        demand_level = car["demand_level"] or "Low"
        booking_count = car["booking_count"] or 0
        season = car["season"] or "Normal"

        # Use trained ML model when available.
        ml_result = predict_car_demand(cursor, car_id)

        if ml_result and ml_result.get("success"):
            predicted_demand = ml_result["predicted_bookings"]

            price_details = get_ml_price_details(
                base_price,
                predicted_demand
            )

            suggested_price = price_details["suggested_price"]
            pricing_method = "ML Demand Prediction"

        else:
            # Fallback to existing demand-based pricing.
            suggested_price = predict_rental_price(
                base_price,
                demand_level,
                booking_count,
                season
            )

            predicted_demand = None
            pricing_method = "Rule-Based Fallback"

        return jsonify({
            "status": "success",
            "car_name": car["car_name"],
            "base_price": base_price,
            "current_price": float(car["rent_per_day"]),
            "demand_level": (
                ml_result["demand_level"]
                if ml_result and ml_result.get("success")
                else demand_level
            ),
            "booking_count": booking_count,
            "season": season,
            "predicted_bookings": predicted_demand,
            "pricing_method": pricing_method,
            "suggested_price": suggested_price
        }), 200

    except Exception as e:
        print("Suggested Price Error:", e)
        return jsonify({
            "status": "error",
            "message": "Could not calculate the suggested price"
        }), 500

    finally:
        cursor.close()
        connection.close()


# OWNER SUGGESTED PRICES

@app.route("/api/owner/<int:owner_id>/suggested-prices", methods=["GET"])
def get_owner_suggested_prices(owner_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({
            "status": "error",
            "message": "Database connection failed"
        }), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            "SELECT car_id FROM cars WHERE owner_id = %s",
            (owner_id,)
        )

        car_ids = [row["car_id"] for row in cursor.fetchall()]

        if car_ids:
            refresh_demand_for_cars(cursor, car_ids)
            connection.commit()

        cursor.execute(
            """
            SELECT
                c.car_id,
                c.car_name,
                c.rent_per_day,
                COALESCE(c.base_rent_per_day, c.rent_per_day) AS base_price,
                d.demand_level,
                d.booking_count,
                d.season
            FROM cars c
            LEFT JOIN car_demand d ON c.car_id = d.car_id
            WHERE c.owner_id = %s
            """,
            (owner_id,)
        )

        cars = cursor.fetchall()
        results = []

        for car in cars:
            base_price = float(car["base_price"])
            current_price = float(car["rent_per_day"])

            demand_level = car["demand_level"] or "Low"
            booking_count = car["booking_count"] or 0
            season = car["season"] or "Normal"

            ml_result = predict_car_demand(cursor, car["car_id"])

            if ml_result and ml_result.get("success"):
                predicted_demand = ml_result["predicted_bookings"]

                price_details = get_ml_price_details(
                    base_price,
                    predicted_demand
                )

                suggested_price = price_details["suggested_price"]
                pricing_method = "ML Demand Prediction"
                demand_level = ml_result["demand_level"]

            else:
                predicted_demand = None

                suggested_price = predict_rental_price(
                    base_price,
                    demand_level,
                    booking_count,
                    season
                )

                pricing_method = "Rule-Based Fallback"

            results.append({
                "car_id": car["car_id"],
                "car_name": car["car_name"],
                "base_price": base_price,
                "current_price": current_price,
                "demand_level": demand_level,
                "booking_count": booking_count,
                "season": season,
                "predicted_bookings": predicted_demand,
                "pricing_method": pricing_method,
                "suggested_price": suggested_price,
                "price_difference": round(
                    suggested_price - current_price
                )
            })

        return jsonify({
            "status": "success",
            "owner_id": owner_id,
            "total_cars": len(results),
            "cars": results
        }), 200

    except Exception as e:
        print("Owner Suggested Price Error:", e)
        return jsonify({
            "status": "error",
            "message": "Could not calculate suggested prices"
        }), 500

    finally:
        cursor.close()
        connection.close()


@app.route("/api/ml/train-demand", methods=["POST"])
def train_demand_model_api():
    connection = get_db_connection()

    if connection is None:
        return jsonify({
            "status": "error",
            "message": "Database connection failed"
        }), 500

    cursor = connection.cursor(dictionary=True)

    try:
        result = train_demand_model(cursor)

        if not result or not result.get("success"):
            return jsonify({
                "status": "error",
                "message": (
                    result.get("message", "Model training failed")
                    if result else "Model training failed"
                )
            }), 400

        return jsonify({
            "status": "success",
            "message": "Demand prediction model trained successfully",
            "training_results": result
        }), 200

    except Exception as e:
        print("ML Training API Error:", e)

        return jsonify({
            "status": "error",
            "message": "Could not train demand prediction model"
        }), 500

    finally:
        cursor.close()
        connection.close()

# TRAIN THE PRICE + RECOMMENDATION MODELS (owner only; they also retrain
# automatically when cars or bookings change)
@app.route("/api/ml/train-models", methods=["POST"])
def train_models_api():
    connection = get_db_connection()

    if connection is None:
        return jsonify({
            "status": "error",
            "message": "Database connection failed"
        }), 500

    cursor = connection.cursor(dictionary=True)

    try:
        return jsonify({
            "status": "success",
            "training_results": train_all_models(cursor)
        }), 200

    except Exception as e:
        print("Train Models API Error:", e)
        return jsonify({
            "status": "error",
            "message": "Could not train the models"
        }), 500

    finally:
        cursor.close()
        connection.close()


# OWNER PRICE SUGGESTION FOR A NEW CAR
@app.route("/api/owner/new-car-price-suggestion", methods=["POST"])
def get_new_car_price_suggestion():
    data = request.get_json(silent=True) or {}
    location = (data.get("location") or "").strip()
    car_type = (data.get("car_type") or "").strip()
    brand = (data.get("brand") or "").strip()
    model = (data.get("model") or "").strip()
    fuel_type = (data.get("fuel_type") or "").strip()
    transmission = (data.get("transmission") or "").strip()
    seating_capacity = data.get("seating_capacity")

    if not location:
        return jsonify({"error": "Enter the car location to get a price suggestion"}), 400

    connection = get_db_connection()
    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)
    try:
        # Try the closest comparable cars first, then broaden the comparison.
        filters = []
        if brand and model and car_type:
            filters.append((
                "LOWER(TRIM(location)) = LOWER(TRIM(%s)) AND "
                "LOWER(TRIM(car_type)) = LOWER(TRIM(%s)) AND "
                "LOWER(TRIM(brand)) = LOWER(TRIM(%s)) AND "
                "LOWER(TRIM(model)) = LOWER(TRIM(%s))",
                (location, car_type, brand, model),
                "same district, car type, brand and model"
            ))
        if brand and car_type:
            filters.append((
                "LOWER(TRIM(location)) = LOWER(TRIM(%s)) AND "
                "LOWER(TRIM(car_type)) = LOWER(TRIM(%s)) AND "
                "LOWER(TRIM(brand)) = LOWER(TRIM(%s))",
                (location, car_type, brand),
                "same district, car type and brand"
            ))
        if car_type:
            filters.append((
                "LOWER(TRIM(location)) = LOWER(TRIM(%s)) AND "
                "LOWER(TRIM(car_type)) = LOWER(TRIM(%s))",
                (location, car_type),
                "same district and car type"
            ))
        filters.append((
            "LOWER(TRIM(location)) = LOWER(TRIM(%s))",
            (location,),
            "same district"
        ))
        if brand and model and car_type:
            filters.append((
                "LOWER(TRIM(car_type)) = LOWER(TRIM(%s)) AND "
                "LOWER(TRIM(brand)) = LOWER(TRIM(%s)) AND "
                "LOWER(TRIM(model)) = LOWER(TRIM(%s))",
                (car_type, brand, model),
                "same car type, brand and model across districts"
            ))
        if car_type:
            filters.append((
                "LOWER(TRIM(car_type)) = LOWER(TRIM(%s))",
                (car_type,),
                "same car type across districts"
            ))
        filters.append(("1 = 1", (), "platform average"))

        benchmark = None
        price_basis = None
        comparable_cars = 0
        pricing_method = "Statistical Benchmark"

        # Trained Random Forest predicts the rent from the car details.
        ml_price = predict_new_car_price(
            cursor, location, car_type, brand,
            fuel_type, transmission, seating_capacity
        )
        if ml_price is not None:
            benchmark = ml_price["price"]
            comparable_cars = ml_price["training_cars"]
            price_basis = "Random Forest trained on listed cars"
            pricing_method = "ML Price Prediction"

        # Fallback: average of the closest comparable cars.
        for where_clause, params, basis in (filters if benchmark is None else []):
            cursor.execute(
                f"SELECT AVG(rent_per_day) AS average_price, COUNT(*) AS car_count "
                f"FROM cars WHERE rent_per_day > 0 AND {where_clause}",
                params
            )
            row = cursor.fetchone() or {}
            if row.get("average_price") is not None:
                benchmark = float(row["average_price"])
                comparable_cars = int(row.get("car_count") or 0)
                price_basis = basis
                break

        if benchmark is None:
            return jsonify({
                "error": "There is not enough rental price data to suggest a price yet. You can enter your own price."
            }), 404

        cursor.execute(
            """
            SELECT COUNT(b.booking_id) AS booking_count,
                   COUNT(DISTINCT c.car_id) AS car_count
            FROM cars c
            LEFT JOIN bookings b
              ON b.car_id = c.car_id
             AND b.booking_status IN ('completed', 'confirmed', 'pending')
            WHERE LOWER(TRIM(c.location)) = LOWER(TRIM(%s))
            """,
            (location,)
        )
        district = cursor.fetchone() or {}
        district_bookings = int(district.get("booking_count") or 0)
        district_cars = int(district.get("car_count") or 0)

        cursor.execute(
            """
            SELECT COUNT(b.booking_id) AS booking_count,
                   COUNT(DISTINCT c.car_id) AS car_count
            FROM cars c
            LEFT JOIN bookings b
              ON b.car_id = c.car_id
             AND b.booking_status IN ('completed', 'confirmed', 'pending')
            """
        )
        platform = cursor.fetchone() or {}
        platform_bookings = int(platform.get("booking_count") or 0)
        platform_cars = int(platform.get("car_count") or 0)

        district_per_car = district_bookings / district_cars if district_cars else 0
        platform_per_car = platform_bookings / platform_cars if platform_cars else 0
        if district_cars and platform_per_car > 0:
            ratio = district_per_car / platform_per_car
            multiplier = max(0.90, min(1.10, 1 + ((ratio - 1) * 0.08)))
        else:
            multiplier = 1.0

        suggested_price = max(50, int(round((benchmark * multiplier) / 50) * 50))
        if district_cars == 0:
            demand_level = "Not enough district data"
        elif platform_per_car <= 0:
            demand_level = "Medium"
        elif district_per_car > platform_per_car * 1.15:
            demand_level = "High"
        elif district_per_car < platform_per_car * 0.85:
            demand_level = "Low"
        else:
            demand_level = "Medium"

        return jsonify({
            "status": "success",
            "location": location,
            "car_type": car_type or None,
            "brand": brand or None,
            "model": model or None,
            "benchmark_price": round(benchmark, 2),
            "suggested_price": suggested_price,
            "price_basis": price_basis,
            "comparable_cars": comparable_cars,
            "district_booking_count": district_bookings,
            "district_car_count": district_cars,
            "district_demand_per_car": round(district_per_car, 2),
            "platform_demand_per_car": round(platform_per_car, 2),
            "demand_level": demand_level,
            "pricing_method": pricing_method,
            "message": "Suggested using comparable rental prices and historical district booking demand. You can accept it or enter your own price."
        }), 200
    except Exception as e:
        print("New Car Price Suggestion Error:", e)
        return jsonify({"error": "Could not calculate a rental price suggestion"}), 500
    finally:
        cursor.close()
        connection.close()


# APPLY THE AI SUGGESTED PRICE TO A CAR (owner only)


@app.route("/api/cars/<int:car_id>/apply-suggested-price", methods=["PUT"])
def apply_suggested_price(car_id):
    owner_id = g.current_user_id
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            "SELECT car_id FROM cars WHERE car_id = %s AND owner_id = %s",
            (car_id, owner_id)
        )

        if cursor.fetchone() is None:
            return jsonify({
                "error": "Car not found or does not belong to this owner"
            }), 404

        refresh_demand_for_cars(cursor, [car_id])

        cursor.execute(
            """
            SELECT
                c.rent_per_day,
                COALESCE(c.base_rent_per_day, c.rent_per_day) AS base_price,
                d.demand_level,
                d.booking_count,
                d.season
            FROM cars c
            LEFT JOIN car_demand d ON c.car_id = d.car_id
            WHERE c.car_id = %s
            """,
            (car_id,)
        )

        car = cursor.fetchone()

        if car is None:
            return jsonify({"error": "Car not found"}), 404

        base_price = float(car["base_price"])
        old_price = float(car["rent_per_day"])

        demand_level = car["demand_level"] or "Low"
        booking_count = car["booking_count"] or 0
        season = car["season"] or "Normal"

        ml_result = predict_car_demand(cursor, car_id)

        if ml_result and ml_result.get("success"):
            predicted_demand = ml_result["predicted_bookings"]

            price_details = get_ml_price_details(
                base_price,
                predicted_demand
            )

            suggested_price = price_details["suggested_price"]
            pricing_method = "ML Demand Prediction"

        else:
            suggested_price = predict_rental_price(
                base_price,
                demand_level,
                booking_count,
                season
            )

            pricing_method = "Rule-Based Fallback"

        suggested_price = round(float(suggested_price))

        if suggested_price <= 0:
            return jsonify({
                "error": "Suggested price is not valid"
            }), 400

        cursor.execute(
            """
            UPDATE cars
            SET base_rent_per_day = COALESCE(base_rent_per_day, rent_per_day),
                rent_per_day = %s
            WHERE car_id = %s AND owner_id = %s
            """,
            (suggested_price, car_id, owner_id)
        )

        connection.commit()

        return jsonify({
            "message": "Suggested price applied successfully",
            "car_id": car_id,
            "old_price": old_price,
            "new_price": suggested_price,
            "pricing_method": pricing_method
        }), 200

    except Exception as e:
        print("Apply Suggested Price Error:", e)
        connection.rollback()

        return jsonify({
            "error": "Could not apply the suggested price"
        }), 500

    finally:
        cursor.close()
        connection.close()


# WHICH DAYS / MONTHS GET THE MOST BOOKINGS (learned from booking history)
@app.route("/api/demand-insights", methods=["GET"])
def get_demand_insights():
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        return jsonify(build_demand_insights(cursor)), 200

    except Exception as e:
        print("Demand Insights Error:", e)
        return jsonify({"error": "Could not analyse booking demand"}), 500

    finally:
        cursor.close()
        connection.close()


# CHECK CAR AVAILABILITY
@app.route("/api/cars/<int:car_id>/availability", methods=["GET"])
def check_car_availability(car_id):
    pickup_date = request.args.get("pickup_date")
    return_date = request.args.get("return_date")

    if not pickup_date or not return_date:
        return jsonify({
            "status": "error",
            "message": "Pickup date and return date are required"
        }), 400

    try:
        start_date = datetime.strptime(pickup_date, "%Y-%m-%d").date()
        end_date = datetime.strptime(return_date, "%Y-%m-%d").date()

        if end_date <= start_date:
            return jsonify({
                "status": "error",
                "message": "Return date must be after pickup date"
            }), 400

    except ValueError:
        return jsonify({
            "status": "error",
            "message": "Invalid date format. Use YYYY-MM-DD"
        }), 400

    connection = get_db_connection()

    if connection is None:
        return jsonify({
            "status": "error",
            "message": "Database connection failed"
        }), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            "SELECT car_id, availability_status FROM cars WHERE car_id = %s",
            (car_id,)
        )

        car = cursor.fetchone()

        if not car:
            return jsonify({
                "status": "error",
                "message": "Car not found"
            }), 404

        if car["availability_status"] != "available":
            return jsonify({
                "status": "success",
                "car_id": car_id,
                "available": False,
                "message": "This car is currently not available for rent"
            }), 200

        # Apply the same one-day buffer used by create_booking().
        cursor.execute(
            """
            SELECT booking_id
            FROM bookings
            WHERE car_id = %s
            AND booking_status IN ('pending', 'confirmed')
            AND %s <= DATE_ADD(return_date, INTERVAL 1 DAY)
            AND %s >= DATE_SUB(pickup_date, INTERVAL 1 DAY)
            LIMIT 1
            """,
            (car_id, start_date, end_date)
        )

        booking = cursor.fetchone()

        if booking:
            return jsonify({
                "status": "success",
                "car_id": car_id,
                "available": False,
                "message": "Car is already booked for these dates"
            }), 200

        return jsonify({
            "status": "success",
            "car_id": car_id,
            "available": True,
            "message": "Car is available for these dates"
        }), 200

    except Exception as e:
        print("Availability Error:", e)
        return jsonify({
            "status": "error",
            "message": "Could not check availability"
        }), 500

    finally:
        cursor.close()
        connection.close()

# GET OWNER PROFILE
@app.route("/api/owner/<int:owner_id>/profile", methods=["GET"])
def get_owner_profile(owner_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT user_id, name, email, phone, role
            FROM users
            WHERE user_id = %s AND role = 'owner'
            """,
            (owner_id,)
        )

        owner = cursor.fetchone()

        if owner is None:
            return jsonify({"error": "Owner not found"}), 404

        return jsonify({
            "message": "Owner profile retrieved successfully",
            "profile": owner
        }), 200

    finally:
        cursor.close()
        connection.close()


# UPDATE OWNER PROFILE
@app.route("/api/owner/<int:owner_id>/profile", methods=["PUT"])
def update_owner_profile(owner_id):
    data = request.get_json() or {}

    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower() or None
    phone = (data.get("phone") or "").strip()

    if not name or not phone:
        return jsonify({
            "error": "Name and mobile number are required"
        }), 400

    if not phone.isdigit() or len(phone) != 10:
        return jsonify({
            "error": "Enter a valid 10-digit mobile number"
        }), 400

    if email and not EMAIL_PATTERN.match(email):
        return jsonify({"error": "Please enter a valid email address"}), 400

    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT user_id FROM users
            WHERE user_id = %s AND role = 'owner'
            """,
            (owner_id,)
        )

        owner = cursor.fetchone()

        if owner is None:
            return jsonify({"error": "Owner not found"}), 404

        cursor.execute(
            """
            UPDATE users
            SET name = %s, email = %s, phone = %s
            WHERE user_id = %s AND role = 'owner'
            """,
            (name, email, phone, owner_id)
        )

        connection.commit()

        return jsonify({
            "message": "Owner profile updated successfully",
            "profile": {
                "user_id": owner_id,
                "name": name,
                "email": email,
                "phone": phone,
                "role": "owner"
            }
        }), 200

    except Exception as e:
        connection.rollback()
        print("Update Owner Profile Error:", e)

        return jsonify({
            "error": "This email or mobile number may already be registered"
        }), 409

    finally:
        cursor.close()
        connection.close()

# GET CARS LISTED BY AN OWNER
@app.route("/api/owner/<int:owner_id>/cars", methods=["GET"])
def get_owner_cars(owner_id):
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT user_id FROM users
            WHERE user_id = %s AND role = 'owner'
            """,
            (owner_id,)
        )

        owner = cursor.fetchone()

        if owner is None:
            return jsonify({"error": "Owner not found"}), 404

        cursor.execute(
            """
            SELECT *
            FROM cars
            WHERE owner_id = %s
            ORDER BY created_at DESC
            """,
            (owner_id,)
        )

        cars = cursor.fetchall()

        return jsonify({
            "message": "Owner cars retrieved successfully",
            "total_cars": len(cars),
            "cars": cars
        }), 200

    except Exception as e:
        print("Owner Cars Error:", e)
        return jsonify({"error": "Could not retrieve owner cars"}), 500

    finally:
        cursor.close()
        connection.close()

# UPDATE OWNER CAR
@app.route("/api/cars/<int:car_id>", methods=["PUT"])
def update_car(car_id):
    data = request.get_json() or {}

    owner_id = data.get("owner_id")
    availability_status = data.get("availability_status") or None

    if availability_status not in (None, "available", "unavailable"):
        return jsonify({"error": "Availability must be available or unavailable"}), 400

    car_name = data.get("car_name")
    registration_number = data.get("registration_number")
    rent_per_day = data.get("rent_per_day")

    if not all([owner_id, car_name, registration_number, rent_per_day]):
        return jsonify({"error": "Please fill all required fields"}), 400

    try:
        owner_id = int(owner_id)
        rent_per_day = float(rent_per_day)

        if rent_per_day <= 0:
            return jsonify({"error": "Rent must be greater than zero"}), 400

    except (ValueError, TypeError):
        return jsonify({"error": "Invalid owner ID or rent amount"}), 400

    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT car_id, location FROM cars
            WHERE car_id = %s AND owner_id = %s
            """,
            (car_id, owner_id)
        )

        car = cursor.fetchone()

        if car is None:
            return jsonify({"error": "Car not found or does not belong to this owner"}), 404

        # Cars saved before district validation keep their old location until the owner changes it.
        new_location = normalize_district(data.get("location"))
        if new_location is None:
            submitted = str(data.get("location") or "").strip()
            if submitted and submitted.lower() == str(car.get("location") or "").strip().lower():
                new_location = submitted
            else:
                return jsonify({"error": "Please select a valid Tamil Nadu district as the car location"}), 400

        cursor.execute(
            """
            UPDATE cars
            SET car_name = %s,
                brand = %s,
                model = %s,
                car_type = %s,
                registration_number = %s,
                fuel_type = %s,
                transmission = %s,
                seating_capacity = %s,
                location = %s,
                rent_per_day = %s,
                base_rent_per_day = %s,
                availability_status = COALESCE(%s, availability_status)
            WHERE car_id = %s AND owner_id = %s
            """,
            (
                car_name,
                data.get("brand"),
                data.get("model"),
                data.get("car_type"),
                registration_number,
                data.get("fuel_type"),
                data.get("transmission"),
                data.get("seating_capacity"),
                new_location,
                rent_per_day,
                rent_per_day,
                availability_status,
                car_id,
                owner_id
            )
        )

        connection.commit()

        return jsonify({
            "message": "Car updated successfully",
            "car_id": car_id
        }), 200

    except Exception as e:
        print("Update Car Error:", e)
        connection.rollback()
        return jsonify({
            "error": "Could not update car. Check the registration number."
        }), 400

    finally:
        cursor.close()
        connection.close()


# DELETE OWNER CAR

@app.route("/api/cars/<int:car_id>", methods=["DELETE"])
def delete_car(car_id):
    data = request.get_json(silent=True) or {}
    owner_id = data.get("owner_id")

    if not owner_id:
        return jsonify({"error": "Owner ID is required"}), 400

    try:
        owner_id = int(owner_id)
    except (ValueError, TypeError):
        return jsonify({"error": "Invalid owner ID"}), 400

    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT car_id FROM cars
            WHERE car_id = %s AND owner_id = %s
            """,
            (car_id, owner_id)
        )

        car = cursor.fetchone()

        if car is None:
            return jsonify({
                "error": "Car not found or does not belong to this owner"
            }), 404

        cursor.execute(
            "SELECT booking_id FROM bookings WHERE car_id = %s LIMIT 1",
            (car_id,)
        )

        if cursor.fetchone():
            return jsonify({
                "error": "This car has booking history and cannot be deleted"
            }), 409

        cursor.execute(
            "DELETE FROM car_demand WHERE car_id = %s",
            (car_id,)
        )

        cursor.execute(
            "DELETE FROM cars WHERE car_id = %s AND owner_id = %s",
            (car_id, owner_id)
        )

        connection.commit()

        return jsonify({
            "message": "Car deleted successfully",
            "car_id": car_id
        }), 200

    except Exception as e:
        print("Delete Car Error:", e)
        connection.rollback()
        return jsonify({"error": "Could not delete car"}), 500

    finally:
        cursor.close()
        connection.close()



# PUBLIC PLATFORM-WIDE REVIEWS
@app.route("/api/reviews", methods=["GET"])
def get_public_reviews():
    update_completed_bookings()
    connection = get_db_connection()
    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)
    try:
        cursor.execute(
            """
            SELECT
                r.review_id,
                r.rating,
                r.comments,
                r.review_date,
                c.car_name,
                'Verified Customer' AS customer_name
            FROM reviews r
            JOIN bookings b ON b.booking_id = r.booking_id
            JOIN cars c ON c.car_id = r.car_id
            WHERE b.booking_status = 'completed'
            ORDER BY r.review_date DESC
            """
        )
        reviews = cursor.fetchall()

        cursor.execute(
            """
            SELECT
                COALESCE(ROUND(AVG(r.rating), 1), 0) AS average_rating,
                COUNT(r.review_id) AS total_reviews
            FROM reviews r
            JOIN bookings b ON b.booking_id = r.booking_id
            WHERE b.booking_status = 'completed'
            """
        )
        summary = cursor.fetchone() or {"average_rating": 0, "total_reviews": 0}

        for review in reviews:
            if review.get("review_date"):
                review["review_date"] = review["review_date"].strftime("%Y-%m-%d")

        return jsonify({"reviews": reviews, "summary": summary}), 200
    except Exception as e:
        print("Get Public Reviews Error:", e)
        return jsonify({"error": "Could not retrieve reviews"}), 500
    finally:
        cursor.close()
        connection.close()


# CUSTOMER SUBMIT REVIEW
@app.route("/api/reviews", methods=["POST"])
def submit_review():
    data = request.get_json(silent=True) or {}

    booking_id = data.get("booking_id")
    customer_id = data.get("customer_id")
    rating = data.get("rating")
    comments = data.get("comments", "")

    if not booking_id or not customer_id or rating is None:
        return jsonify({"error": "Booking ID, Customer ID and rating are required"}), 400

    try:
        booking_id = int(booking_id)
        customer_id = int(customer_id)
        rating = int(rating)
    except (ValueError, TypeError):
        return jsonify({"error": "Invalid booking, customer or rating"}), 400

    if rating < 1 or rating > 5:
        return jsonify({"error": "Rating must be between 1 and 5"}), 400

    connection = get_db_connection()
    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)
    try:
        cursor.execute(
            """
            SELECT booking_id, car_id
            FROM bookings
            WHERE booking_id = %s
              AND customer_id = %s
              AND booking_status = 'completed'
            """,
            (booking_id, customer_id)
        )
        booking = cursor.fetchone()

        if booking is None:
            return jsonify({"error": "Only your completed bookings can be reviewed"}), 403

        cursor.execute(
            "SELECT review_id FROM reviews WHERE booking_id = %s",
            (booking_id,)
        )
        if cursor.fetchone():
            return jsonify({"error": "You have already reviewed this booking"}), 409

        cursor.execute(
            """
            INSERT INTO reviews (car_id, customer_id, booking_id, rating, comments)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (booking["car_id"], customer_id, booking_id, rating,
             comments.strip() if isinstance(comments, str) else "")
        )
        connection.commit()

        return jsonify({
            "message": "Review submitted successfully",
            "review_id": cursor.lastrowid
        }), 201

    except Exception as e:
        print("Submit Review Error:", e)
        connection.rollback()
        return jsonify({"error": "Could not submit review"}), 500
    finally:
        cursor.close()
        connection.close()


# ANALYTICS & REPORTING
@app.route("/api/analytics/<int:user_id>", methods=["GET"])
def get_analytics(user_id):
    update_completed_bookings()
    connection = get_db_connection()

    if connection is None:
        return jsonify({"error": "Database connection failed"}), 500

    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute(
            "SELECT user_id, role FROM users WHERE user_id = %s",
            (user_id,)
        )
        user = cursor.fetchone()

        if user is None or user["role"] not in ("owner", "customer"):
            return jsonify({"error": "Valid owner or customer account not found"}), 404

        cursor.execute("SELECT COUNT(*) AS total_cars FROM cars")
        platform_cars = cursor.fetchone()

        cursor.execute("SELECT COUNT(*) AS total_bookings FROM bookings")
        platform_bookings = cursor.fetchone()

        cursor.execute(
            "SELECT COUNT(*) AS completed_bookings FROM bookings WHERE booking_status = 'completed'"
        )
        platform_completed = cursor.fetchone()

        cursor.execute(
            """
            SELECT
                COALESCE(ROUND(AVG(r.rating), 1), 0) AS average_rating,
                COUNT(r.review_id) AS total_reviews
            FROM reviews r
            JOIN bookings b ON b.booking_id = r.booking_id
            WHERE b.booking_status = 'completed'
            """
        )
        platform_rating = cursor.fetchone()

        platform_summary = {
            "total_cars": int(platform_cars["total_cars"] or 0),
            "total_bookings": int(platform_bookings["total_bookings"] or 0),
            "completed_bookings": int(platform_completed["completed_bookings"] or 0),
            "average_rating": float(platform_rating["average_rating"] or 0),
            "total_reviews": int(platform_rating["total_reviews"] or 0)
        }

        if user["role"] == "customer":
            cursor.execute(
                """
                SELECT
                    COUNT(*) AS total_bookings,
                    SUM(CASE WHEN booking_status = 'completed' THEN 1 ELSE 0 END) AS completed_bookings,
                    SUM(CASE WHEN booking_status IN ('pending', 'confirmed') THEN 1 ELSE 0 END) AS upcoming_bookings,
                    SUM(CASE WHEN booking_status = 'rejected' THEN 1 ELSE 0 END) AS rejected_bookings,
                    SUM(CASE WHEN booking_status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_bookings
                FROM bookings
                WHERE customer_id = %s
                """,
                (user_id,)
            )
            customer_stats = cursor.fetchone() or {}

            return jsonify({
                "role": "customer",
                "platform": platform_summary,
                "customer": {
                    "total_bookings": int(customer_stats.get("total_bookings") or 0),
                    "completed_bookings": int(customer_stats.get("completed_bookings") or 0),
                    "upcoming_bookings": int(customer_stats.get("upcoming_bookings") or 0),
                    "rejected_bookings": int(customer_stats.get("rejected_bookings") or 0),
                    "cancelled_bookings": int(customer_stats.get("cancelled_bookings") or 0)
                }
            }), 200

        cursor.execute(
            """
            SELECT
                COUNT(DISTINCT c.car_id) AS total_cars,
                COUNT(DISTINCT b.booking_id) AS total_bookings,
                COUNT(DISTINCT CASE WHEN b.booking_status = 'completed' THEN b.booking_id END) AS completed_bookings,
                COUNT(DISTINCT CASE WHEN b.booking_status = 'pending' THEN b.booking_id END) AS pending_bookings,
                COUNT(DISTINCT CASE WHEN b.booking_status = 'confirmed' THEN b.booking_id END) AS confirmed_bookings,
                COALESCE(SUM(CASE WHEN p.payment_status = 'Paid' THEN b.rent_amount ELSE 0 END), 0) AS total_earnings
            FROM cars c
            LEFT JOIN bookings b ON b.car_id = c.car_id
            LEFT JOIN payments p ON p.booking_id = b.booking_id
            WHERE c.owner_id = %s
            """,
            (user_id,)
        )
        owner_stats = cursor.fetchone() or {}

        cursor.execute(
            """
            SELECT
                COALESCE(ROUND(AVG(r.rating), 1), 0) AS average_rating,
                COUNT(r.review_id) AS total_reviews
            FROM reviews r
            JOIN cars c ON c.car_id = r.car_id
            JOIN bookings b ON b.booking_id = r.booking_id
            WHERE c.owner_id = %s AND b.booking_status = 'completed'
            """,
            (user_id,)
        )
        owner_rating = cursor.fetchone() or {}

        return jsonify({
            "role": "owner",
            "platform": platform_summary,
            "owner": {
                "total_cars": int(owner_stats.get("total_cars") or 0),
                "total_bookings": int(owner_stats.get("total_bookings") or 0),
                "completed_bookings": int(owner_stats.get("completed_bookings") or 0),
                "pending_bookings": int(owner_stats.get("pending_bookings") or 0),
                "confirmed_bookings": int(owner_stats.get("confirmed_bookings") or 0),
                "total_earnings": float(owner_stats.get("total_earnings") or 0),
                "average_rating": float(owner_rating.get("average_rating") or 0),
                "total_reviews": int(owner_rating.get("total_reviews") or 0)
            }
        }), 200

    except Exception as e:
        print("Analytics Error:", e)
        return jsonify({"error": "Could not retrieve analytics"}), 500

    finally:
        cursor.close()
        connection.close()


if __name__ == "__main__":
    update_completed_bookings()
    # Debug mode only when explicitly requested: set INTELLIRENT_DEBUG=1
    app.run(debug=os.environ.get("INTELLIRENT_DEBUG") == "1")
