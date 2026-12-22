import { useState, useEffect } from "react";

const API_BASE = "http://127.0.0.1:5000";

// Tamil Nadu districts used for location suggestions.
const TN_DISTRICTS = [
  "Ariyalur","Chengalpattu","Chennai","Coimbatore","Cuddalore","Dharmapuri","Dindigul","Erode",
  "Kallakurichi","Kanchipuram","Kanyakumari","Karur","Krishnagiri","Madurai","Mayiladuthurai",
  "Nagapattinam","Namakkal","Nilgiris","Perambalur","Pudukkottai","Ramanathapuram","Ranipet",
  "Salem","Sivaganga","Tenkasi","Thanjavur","Theni","Thoothukudi","Tiruchirappalli","Tirunelveli",
  "Tirupathur","Tiruppur","Tiruvallur","Tiruvannamalai","Tiruvarur","Vellore","Viluppuram","Virudhunagar",
];

// Text input that suggests districts after 2 typed letters. Behaves like a normal input otherwise.
function LocationInput({ value, onChange, placeholder, required, style, wrapperStyle }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const query = (value || "").trim().toLowerCase();
  const suggestions =
    query.length >= 2
      ? TN_DISTRICTS.filter((d) => d.toLowerCase().includes(query) && d.toLowerCase() !== query)
          .sort((a, b) => Number(b.toLowerCase().startsWith(query)) - Number(a.toLowerCase().startsWith(query)))
          .slice(0, 8)
      : [];

  const choose = (district) => {
    onChange(district);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div style={{ position: "relative", width: "100%", ...wrapperStyle }}>
      <input
        type="text"
        autoComplete="off"
        required={required}
        placeholder={placeholder}
        value={value}
        style={style}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(-1); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || suggestions.length === 0) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, suggestions.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && active >= 0) { e.preventDefault(); choose(suggestions[active]); }
          else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && suggestions.length > 0 && (
        <ul
          role="listbox"
          style={{
            position: "absolute", top: "100%", left: 0, right: 0, zIndex: 50, margin: "4px 0 0",
            padding: "4px 0", listStyle: "none", background: "#fff", border: "1px solid #cbd5e1",
            borderRadius: "8px", boxShadow: "0 8px 20px rgba(15,23,42,0.12)", maxHeight: "220px", overflowY: "auto",
            textAlign: "left",
          }}
        >
          {suggestions.map((d, i) => (
            <li
              key={d}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); choose(d); }}
              style={{ padding: "9px 14px", cursor: "pointer", color: "#0f172a", fontSize: "15px", background: i === active ? "#eff6ff" : "transparent" }}
            >
              {d}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Restore the logged-in user after a page refresh (token + user live in sessionStorage).
const readSavedUser = () => {
  try {
    const token = window.sessionStorage.getItem("intellirent_token");
    const savedUser = window.sessionStorage.getItem("intellirent_user");
    return token && savedUser ? JSON.parse(savedUser) : null;
  } catch {
    return null;
  }
};

// Attach the signed login token to protected API calls. Public endpoints ignore it.
// A 401 on a logged-in request means the token expired, so the session is cleared.
const apiFetch = async (url, options = {}) => {
  const headers = { ...(options.headers || {}) };
  const token = window.sessionStorage.getItem("intellirent_token");
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await window.fetch(url, { ...options, headers });
  if (response.status === 401 && token && !String(url).includes("/api/login")) {
    window.sessionStorage.removeItem("intellirent_token");
    window.sessionStorage.removeItem("intellirent_user");
    window.dispatchEvent(new Event("intellirent-session-expired"));
  }
  return response;
};


// Common Indian car-name catalogue used to auto-fill brand and body type.
// Keep longer names before shorter aliases so "Grand i10 Nios" is matched first.
const CAR_NAME_CATALOGUE = [
  { names: ["hyundai grand i10 nios", "grand i10 nios"], brand: "Hyundai", type: "Hatchback" },
  { names: ["maruti suzuki grand vitara", "grand vitara"], brand: "Maruti Suzuki", type: "SUV" },
  { names: ["toyota urban cruiser hyryder", "urban cruiser hyryder", "hyryder"], brand: "Toyota", type: "SUV" },
  { names: ["mahindra xuv700", "xuv700"], brand: "Mahindra", type: "SUV" },
  { names: ["mahindra xuv300", "xuv300", "xuv 3xo"], brand: "Mahindra", type: "SUV" },
  { names: ["maruti suzuki swift dzire", "swift dzire", "dzire"], brand: "Maruti Suzuki", type: "Sedan" },
  { names: ["hyundai i10", "i10"], brand: "Hyundai", type: "Hatchback" },
  { names: ["hyundai i20", "i20"], brand: "Hyundai", type: "Hatchback" },
  { names: ["hyundai creta", "creta"], brand: "Hyundai", type: "SUV" },
  { names: ["hyundai venue", "venue"], brand: "Hyundai", type: "SUV" },
  { names: ["hyundai verna", "verna"], brand: "Hyundai", type: "Sedan" },
  { names: ["hyundai aura", "aura"], brand: "Hyundai", type: "Sedan" },
  { names: ["maruti suzuki swift", "maruti swift", "swift"], brand: "Maruti Suzuki", type: "Hatchback" },
  { names: ["maruti suzuki baleno", "maruti baleno", "baleno"], brand: "Maruti Suzuki", type: "Hatchback" },
  { names: ["maruti suzuki wagon r", "wagon r"], brand: "Maruti Suzuki", type: "Hatchback" },
  { names: ["maruti suzuki alto", "alto 800", "alto k10", "alto"], brand: "Maruti Suzuki", type: "Hatchback" },
  { names: ["maruti suzuki brezza", "maruti brezza", "brezza"], brand: "Maruti Suzuki", type: "SUV" },
  { names: ["maruti suzuki ertiga", "maruti ertiga", "ertiga"], brand: "Maruti Suzuki", type: "MUV" },
  { names: ["tata nexon", "nexon"], brand: "Tata", type: "SUV" },
  { names: ["tata punch", "punch"], brand: "Tata", type: "SUV" },
  { names: ["tata tiago", "tiago"], brand: "Tata", type: "Hatchback" },
  { names: ["tata tigor", "tigor"], brand: "Tata", type: "Sedan" },
  { names: ["tata harrier", "harrier"], brand: "Tata", type: "SUV" },
  { names: ["tata safari", "safari"], brand: "Tata", type: "SUV" },
  { names: ["kia seltos", "seltos"], brand: "Kia", type: "SUV" },
  { names: ["kia sonet", "sonet"], brand: "Kia", type: "SUV" },
  { names: ["kia carens", "carens"], brand: "Kia", type: "MUV" },
  { names: ["mahindra thar", "thar"], brand: "Mahindra", type: "SUV" },
  { names: ["mahindra scorpio n", "scorpio n", "scorpio"], brand: "Mahindra", type: "SUV" },
  { names: ["toyota innova crysta", "innova crysta", "toyota innova", "innova"], brand: "Toyota", type: "MUV" },
  { names: ["toyota fortuner", "fortuner"], brand: "Toyota", type: "SUV" },
  { names: ["toyota glanza", "glanza"], brand: "Toyota", type: "Hatchback" },
  { names: ["honda city", "city"], brand: "Honda", type: "Sedan" },
  { names: ["honda amaze", "amaze"], brand: "Honda", type: "Sedan" },
  { names: ["honda jazz", "jazz"], brand: "Honda", type: "Hatchback" },
  { names: ["renault kwid", "kwid"], brand: "Renault", type: "Hatchback" },
  { names: ["renault kiger", "kiger"], brand: "Renault", type: "SUV" },
  { names: ["renault triber", "triber"], brand: "Renault", type: "MUV" },
];

const getCarDetailsFromName = (carName) => {
  const normalizedName = String(carName || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!normalizedName) return null;

  for (const entry of CAR_NAME_CATALOGUE) {
    for (const alias of entry.names) {
      const normalizedAlias = alias.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (` ${normalizedName} `.includes(` ${normalizedAlias} `)) {
        return { brand: entry.brand, type: entry.type };
      }
    }
  }
  return null;
};

function App() {
  const [cars, setCars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchLocation, setSearchLocation] = useState("");
  const [pickupDate, setPickupDate] = useState("");
  const [returnDate, setReturnDate] = useState("");
  const [error, setError] = useState("");
  const [filteredCars, setFilteredCars] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [filterCarType, setFilterCarType] = useState("");
  const [filterFuelType, setFilterFuelType] = useState("");
  const [filterTransmission, setFilterTransmission] = useState("");
  const [filterSeats, setFilterSeats] = useState("");
  const [filterMinPrice, setFilterMinPrice] = useState("");
  const [filterMaxPrice, setFilterMaxPrice] = useState("");
  const [sortCarsBy, setSortCarsBy] = useState("price_low");
  const [wishlistCars, setWishlistCars] = useState([]);
  const [wishlistLoading, setWishlistLoading] = useState(false);
  const [wishlistError, setWishlistError] = useState("");
  const [wishlistBusyCarId, setWishlistBusyCarId] = useState(null);

  const [currentPage, setCurrentPage] = useState(() =>
    readSavedUser()?.role === "owner" ? "ownerBookings" : "home"
  );
  const [loggedInUser, setLoggedInUser] = useState(() => readSavedUser());
  // Notification management states
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState("");
  // Analytics dashboard states
  const [analyticsData, setAnalyticsData] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState("");
  const [demandInsights, setDemandInsights] = useState(null);

  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const [registerName, setRegisterName] = useState("");
  const [registerPhone, setRegisterPhone] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerRole, setRegisterRole] = useState("customer");

  const [authMessage, setAuthMessage] = useState("");

  // Customer booking states
  const [selectedCar, setSelectedCar] = useState(null);
  const [bookingPickupLocation, setBookingPickupLocation] = useState("");
  const [bookingPickupDate, setBookingPickupDate] = useState("");
  const [bookingReturnDate, setBookingReturnDate] = useState("");
  const [bookingMessage, setBookingMessage] = useState("");
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  // Owner booking states
  const [ownerBookings, setOwnerBookings] = useState([]);
  const [ownerBookingsLoading, setOwnerBookingsLoading] = useState(false);
  const [ownerBookingsError, setOwnerBookingsError] = useState("");
  const [ownerBookingsMessage, setOwnerBookingsMessage] = useState("");
  const [updatingBookingId, setUpdatingBookingId] = useState(null);
  // Payment method is chosen by the customer while booking (owner only confirms "Paid").
  const [bookingPaymentMethod, setBookingPaymentMethod] = useState("Cash");
  const [updatingPaymentId, setUpdatingPaymentId] = useState(null);
  const [paymentMessage, setPaymentMessage] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [selectedInvoice, setSelectedInvoice] = useState(null);

  // Customer booking history states
  const [customerBookings, setCustomerBookings] = useState([]);
  const [customerBookingsLoading, setCustomerBookingsLoading] = useState(false);
  const [customerBookingsError, setCustomerBookingsError] = useState("");

  // Customer review states
  const [reviewBookingId, setReviewBookingId] = useState(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComments, setReviewComments] = useState("");
  const [reviewMessage, setReviewMessage] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [publicReviews, setPublicReviews] = useState([]);
  const [reviewsSummary, setReviewsSummary] = useState({ average_rating: 0, total_reviews: 0 });
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState("");
  // Owner profile states
  const [ownerProfile, setOwnerProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileMessage, setProfileMessage] = useState("");
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);

  // Owner car listing states
  const [ownerCars, setOwnerCars] = useState([]);
  const [ownerCarsLoading, setOwnerCarsLoading] = useState(false);
  const [ownerCarsError, setOwnerCarsError] = useState("");
  const [ownerSuggestedPrices, setOwnerSuggestedPrices] = useState({});
  const [suggestedPricesError, setSuggestedPricesError] = useState("");
  // Customer intelligent recommendation states
  const [customerRecommendations, setCustomerRecommendations] = useState([]);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationsError, setRecommendationsError] = useState("");
  const [showAllCars, setShowAllCars] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Customer preference form states
  const [customerPreference, setCustomerPreference] = useState({
    preferred_car_type: "",
    preferred_fuel_type: "",
    budget_per_day: "",
    preferred_location: "",
  });
  const [preferencesLoading, setPreferencesLoading] = useState(false);
  const [preferencesEditing, setPreferencesEditing] = useState(false);
  const [preferencesSaving, setPreferencesSaving] = useState(false);
  const [preferencesMessage, setPreferencesMessage] = useState("");
  const [preferencesError, setPreferencesError] = useState("");
  const [carMessage, setCarMessage] = useState("");
  const [carSubmitting, setCarSubmitting] = useState(false);
  const [editingCarId, setEditingCarId] = useState(null);

  // Add car form fields
  const [carName, setCarName] = useState("");
  const [carBrand, setCarBrand] = useState("");
  const [carModel, setCarModel] = useState("");
  const [carType, setCarType] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [fuelType, setFuelType] = useState("");
  const [transmission, setTransmission] = useState("");
  const [seatingCapacity, setSeatingCapacity] = useState("");
  const [carLocation, setCarLocation] = useState("");
  const [carRent, setCarRent] = useState("");
  const [carAvailability, setCarAvailability] = useState("available");
  const [newCarPriceSuggestion, setNewCarPriceSuggestion] = useState(null);
  const [newCarPriceLoading, setNewCarPriceLoading] = useState(false);
  const [newCarPriceError, setNewCarPriceError] = useState("");

  const today = new Date(
    Date.now() - new Date().getTimezoneOffset() * 60000
  )
    .toISOString()
    .split("T")[0];

  const bookingDays =
    bookingPickupDate &&
    bookingReturnDate &&
    bookingReturnDate > bookingPickupDate
      ? Math.round(
          (Date.parse(bookingReturnDate) -
            Date.parse(bookingPickupDate)) /
            86400000
        )
      : 0;

  const bookingTotal =
    selectedCar && bookingDays > 0
      ? Number(selectedCar.rent_per_day) * bookingDays
      : 0;

  // Search cars
  const handleSearch = async () => {
    if (!pickupDate || !returnDate) {
      alert("Please select both pickup and return dates.");
      return;
    }

    if (returnDate <= pickupDate) {
      alert("Return date must be after pickup date.");
      return;
    }

    try {
      const query = new URLSearchParams({
        pickup_date: pickupDate,
        return_date: returnDate,
      });
      if (searchLocation.trim()) query.set("location", searchLocation.trim());
      if (filterCarType) query.set("car_type", filterCarType);
      if (filterFuelType) query.set("fuel_type", filterFuelType);
      if (filterTransmission) query.set("transmission", filterTransmission);
      if (filterSeats) query.set("seating_capacity", filterSeats);
      if (filterMinPrice !== "") query.set("min_price", filterMinPrice);
      if (filterMaxPrice !== "") query.set("max_price", filterMaxPrice);
      query.set("sort", sortCarsBy);

      const response = await apiFetch(`${API_BASE}/api/cars/search?${query.toString()}`);

      if (!response.ok) {
        throw new Error("Search failed");
      }

      const availableCars = await response.json();

      setFilteredCars(Array.isArray(availableCars) ? availableCars : []);
      setHasSearched(true);
      setShowAllCars(true);
      window.setTimeout(() => {
        document.getElementById("featured")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 120);
    } catch (error) {
      alert("Unable to check car availability. Please try again.");
    }
  };

  // Customer-only wishlist helpers
  const loadWishlist = async (customerId = loggedInUser?.user_id) => {
    if (!customerId) return;
    setWishlistLoading(true);
    setWishlistError("");
    try {
      const response = await apiFetch(`${API_BASE}/api/wishlist/${customerId}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load wishlist.");
      setWishlistCars(Array.isArray(data) ? data : []);
    } catch (err) {
      setWishlistError(err.message || "Unable to load wishlist.");
    } finally {
      setWishlistLoading(false);
    }
  };

  const toggleWishlist = async (car) => {
    if (loggedInUser?.role !== "customer") {
      setAuthMessage("Please log in as a customer to use Wishlist.");
      setCurrentPage("login");
      return;
    }
    const alreadySaved = wishlistCars.some((item) => Number(item.car_id) === Number(car.car_id));
    setWishlistBusyCarId(car.car_id);
    try {
      const response = await apiFetch(`${API_BASE}/api/wishlist/${car.car_id}`, { method: alreadySaved ? "DELETE" : "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Wishlist update failed.");
      if (alreadySaved) setWishlistCars((items) => items.filter((item) => Number(item.car_id) !== Number(car.car_id)));
      else setWishlistCars((items) => [car, ...items.filter((item) => Number(item.car_id) !== Number(car.car_id))]);
    } catch (err) {
      alert(err.message || "Unable to update wishlist.");
    } finally {
      setWishlistBusyCarId(null);
    }
  };

  // Login
  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthMessage("");

    try {
      const response = await apiFetch(
        `${API_BASE}/api/login`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            identifier: loginIdentifier.trim(),
            password: loginPassword,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setAuthMessage(
          data.error || data.message || "Login failed"
        );
        return;
      }

      if (!data.token) {
        setAuthMessage("Login response did not include a security token. Please try again.");
        return;
      }
      window.sessionStorage.setItem("intellirent_token", data.token);
      setLoggedInUser(data.user);

if (data.user.role === "owner") {
  // First-time owners go to My Cars; owners who already listed cars go
  // directly to Booking Requests after login.
  setOwnerCarsLoading(true);
  setOwnerCarsError("");
  apiFetch(`${API_BASE}/api/owner/${data.user.user_id}/cars`)
    .then(async (res) => {
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || result.message || "Unable to load your cars.");
      const cars = Array.isArray(result) ? result : (result.cars || []);
      setOwnerCars(cars);
      if (cars.length > 0) {
        setCurrentPage("ownerBookings");
        setOwnerBookingsMessage("");
        setOwnerBookingsError("");
        setOwnerBookingsLoading(true);
        try {
          const bookingsResponse = await apiFetch(`${API_BASE}/api/owner/${data.user.user_id}/bookings`);
          const bookingsData = await bookingsResponse.json();
          if (!bookingsResponse.ok) throw new Error(bookingsData.error || bookingsData.message || "Could not load booking requests.");
          setOwnerBookings(Array.isArray(bookingsData) ? bookingsData : (bookingsData.bookings || []));
        } catch (bookingError) {
          setOwnerBookingsError(bookingError.message || "Could not load booking requests.");
        } finally {
          setOwnerBookingsLoading(false);
        }
      } else {
        setCurrentPage("ownerCars");
      }
    })
    .catch((error) => {
      setOwnerCarsError(error.message || "Unable to load your cars.");
      setCurrentPage("ownerCars");
    })
    .finally(() => setOwnerCarsLoading(false));
} else {
  setCurrentPage("home");
  setShowAllCars(false);
  loadCustomerPreferences(data.user.user_id);
  loadCustomerRecommendations(data.user.user_id);
  loadWishlist(data.user.user_id);
}

setLoginIdentifier("");
setLoginPassword("");
setAuthMessage("");

    } catch (error) {
      setAuthMessage("Unable to connect to the server.");
    }
  };

  // Registration
  const handleRegister = async (e) => {
    e.preventDefault();
    setAuthMessage("");

    if (!/^[0-9]{10}$/.test(registerPhone.trim())) {
      setAuthMessage("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (registerPassword.length < 9) {
      setAuthMessage("Password must be more than 8 characters.");
      return;
    }

    if (!/[A-Za-z]/.test(registerPassword) || !/[0-9]/.test(registerPassword)) {
      setAuthMessage("Password must contain at least one alphabet and one number.");
      return;
    }

    try {
      const response = await apiFetch(
        `${API_BASE}/api/register`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: registerName.trim(),
            phone: registerPhone.trim(),
            email: registerEmail.trim(),
            password: registerPassword,
            role: registerRole,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setAuthMessage(
          data.error || data.message || "Registration failed"
        );
        return;
      }

      alert("Registration successful! Please login.");

      setLoginIdentifier(registerPhone.trim());

      setRegisterName("");
      setRegisterPhone("");
      setRegisterEmail("");
      setRegisterPassword("");
      setRegisterRole("customer");

      setCurrentPage("login");
    } catch (error) {
      setAuthMessage("Unable to connect to the server.");
    }
  };

  // Load personalised car recommendations for a customer
  const loadCustomerRecommendations = async (customerId) => {
    if (!customerId) return;

    setRecommendationsLoading(true);
    setRecommendationsError("");

    try {
      const response = await apiFetch(
        `${API_BASE}/api/recommendations/${customerId}`
      );
      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error === "Customer preferences not found"
            ? "No saved preferences found for your account yet."
            : data.error || "Unable to load recommendations."
        );
      }

      setCustomerRecommendations(data.recommendations || []);
    } catch (error) {
      setCustomerRecommendations([]);
      setRecommendationsError(error.message || "Unable to load recommendations.");
    } finally {
      setRecommendationsLoading(false);
    }
  };

  // Load saved preferences for the logged-in customer
  const loadCustomerPreferences = async (customerId) => {
    if (!customerId) return;
    setPreferencesLoading(true);
    setPreferencesError("");
    setPreferencesMessage("");
    try {
      const response = await apiFetch(`${API_BASE}/api/customer/${customerId}/preferences`);
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 404) {
          setCustomerPreference({ preferred_car_type: "", preferred_fuel_type: "", budget_per_day: "", preferred_location: "" });
          setPreferencesEditing(true);
          return;
        }
        throw new Error(data.error || "Unable to load preferences.");
      }
      setCustomerPreference({
        preferred_car_type: data.preferences.preferred_car_type || "",
        preferred_fuel_type: data.preferences.preferred_fuel_type || "",
        budget_per_day: data.preferences.budget_per_day ?? "",
        preferred_location: data.preferences.preferred_location || "",
      });
      setPreferencesEditing(false);
    } catch (error) {
      setPreferencesError(error.message || "Unable to load preferences.");
    } finally {
      setPreferencesLoading(false);
    }
  };

  const openCustomerPreferences = () => {
    if (!loggedInUser || loggedInUser.role !== "customer") return;
    setCurrentPage("customerPreferences");
    setPreferencesEditing(false);
    loadCustomerPreferences(loggedInUser.user_id);
  };

  const handleSaveCustomerPreferences = async (e) => {
    e.preventDefault();
    if (!loggedInUser || loggedInUser.role !== "customer") return;
    if (!customerPreference.preferred_car_type || !customerPreference.preferred_fuel_type ||
        !customerPreference.budget_per_day || Number(customerPreference.budget_per_day) <= 0 ||
        !customerPreference.preferred_location.trim()) {
      setPreferencesError("Please complete all preference fields with a valid daily budget.");
      return;
    }
    setPreferencesSaving(true);
    setPreferencesError("");
    setPreferencesMessage("");
    try {
      const response = await apiFetch(`${API_BASE}/api/customer/${loggedInUser.user_id}/preferences`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferred_car_type: customerPreference.preferred_car_type,
          preferred_fuel_type: customerPreference.preferred_fuel_type,
          budget_per_day: Number(customerPreference.budget_per_day),
          preferred_location: customerPreference.preferred_location.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save preferences.");
      setPreferencesMessage("Your preferences have been saved successfully.");
      setPreferencesEditing(false);
      await loadCustomerRecommendations(loggedInUser.user_id);
      setCurrentPage("home");
      setShowAllCars(false);
      setTimeout(() => document.getElementById("recommendations")?.scrollIntoView({ behavior: "smooth", block: "start" }), 180);
    } catch (error) {
      setPreferencesError(error.message || "Could not save preferences.");
    } finally {
      setPreferencesSaving(false);
    }
  };

  // Open booking form
  const handleBookNow = (car) => {
    if (!loggedInUser) {
      alert("Please login as a customer to book a car.");
      setCurrentPage("login");
      return;
    }

    if (loggedInUser.role !== "customer") {
      alert("Only customers can book cars.");
      return;
    }

    setSelectedCar(car);
    setBookingPickupLocation(
      searchLocation.trim() || car.location || ""
    );
    setBookingPickupDate(pickupDate);
    setBookingReturnDate(returnDate);
    setBookingPaymentMethod("Cash");
    setBookingMessage("");
    setCurrentPage("booking");
  };

  // Submit booking
  const handleBookingSubmit = async (e) => {
    e.preventDefault();
    setBookingMessage("");

    if (!loggedInUser || loggedInUser.role !== "customer") {
      setBookingMessage("Please login with a customer account.");
      return;
    }

    if (!bookingPickupLocation.trim()) {
      setBookingMessage("Please enter your pickup location.");
      return;
    }

    if (!bookingPickupDate || !bookingReturnDate) {
      setBookingMessage("Please select pickup and return dates.");
      return;
    }

    if (bookingPickupDate < today) {
      setBookingMessage("Pickup date cannot be in the past.");
      return;
    }

    if (bookingReturnDate <= bookingPickupDate) {
      setBookingMessage("Return date must be after pickup date.");
      return;
    }

    setBookingSubmitting(true);

    try {
      const response = await apiFetch(
        `${API_BASE}/api/bookings`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            customer_id: loggedInUser.user_id,
            car_id: selectedCar.car_id,
            pickup_location: bookingPickupLocation.trim(),
            pickup_date: bookingPickupDate,
            return_date: bookingReturnDate,
            payment_method: bookingPaymentMethod,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setBookingMessage(
          data.error || data.message || "Booking request failed."
        );
        return;
      }

      alert(
        `Booking request submitted successfully! Booking ID: ${data.booking_id}`
      );

      setSelectedCar(null);
      setBookingPickupLocation("");
      setBookingPickupDate("");
      setBookingReturnDate("");
      setBookingPaymentMethod("Cash");
      setBookingMessage("");
      setCurrentPage("home");
    } catch (error) {
      setBookingMessage(
        "Unable to connect to the server. Please try again."
      );
    } finally {
      setBookingSubmitting(false);
    }
  };

  // Load owner booking requests
  const loadOwnerBookings = async () => {
    if (!loggedInUser || loggedInUser.role !== "owner") {
      return;
    }

    setOwnerBookingsLoading(true);
    setOwnerBookingsError("");

    try {
      const response = await apiFetch(
        `${API_BASE}/api/owner/${loggedInUser.user_id}/bookings`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Could not load booking requests."
        );
      }

      setOwnerBookings(
        Array.isArray(data) ? data : data.bookings || []
      );
    } catch (error) {
      setOwnerBookingsError(error.message);
    } finally {
      setOwnerBookingsLoading(false);
    }
  };

  // Open owner booking page
  const openOwnerBookings = () => {
    if (!loggedInUser || loggedInUser.role !== "owner") {
      alert("Please login with an owner account.");
      return;
    }

    setOwnerBookingsMessage("");
    setOwnerBookingsError("");
    setCurrentPage("ownerBookings");
    loadOwnerBookings();
  };
  // Load owner profile
  const loadOwnerProfile = async () => {
    if (!loggedInUser || loggedInUser.role !== "owner") return;

    setProfileLoading(true);
    setProfileError("");
    setProfileMessage("");

    try {
      const response = await apiFetch(
        `${API_BASE}/api/owner/${loggedInUser.user_id}/profile`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to load profile.");
      }

      const profile = data.profile;

      setOwnerProfile(profile);
      setProfileName(profile.name || "");
      setProfileEmail(profile.email || "");
      setProfilePhone(profile.phone || "");
    } catch (error) {
      setProfileError(error.message);
    } finally {
      setProfileLoading(false);
    }
  };

  // Open owner profile page
  const openOwnerProfile = () => {
    if (!loggedInUser || loggedInUser.role !== "owner") return;

    setProfileEditing(false);
    setCurrentPage("ownerProfile");
    loadOwnerProfile();
  };

  // Update owner profile
  const handleProfileUpdate = async (e) => {
    e.preventDefault();

    setProfileError("");
    setProfileMessage("");

    if (!profileName.trim()) {
      setProfileError("Please enter your name.");
      return;
    }

    if (!/^[0-9]{10}$/.test(profilePhone.trim())) {
      setProfileError("Enter a valid 10-digit mobile number.");
      return;
    }

    setProfileSaving(true);

    try {
      const response = await apiFetch(
        `${API_BASE}/api/owner/${loggedInUser.user_id}/profile`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: profileName.trim(),
            email: profileEmail.trim(),
            phone: profilePhone.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to update profile.");
      }

      setOwnerProfile(data.profile);

      // Update the welcome name in the navbar too
      setLoggedInUser((previousUser) => ({
        ...previousUser,
        name: data.profile.name,
        email: data.profile.email,
        phone: data.profile.phone,
      }));

      setProfileEditing(false);
      setProfileMessage("Profile updated successfully!");
    } catch (error) {
      setProfileError(error.message);
    } finally {
      setProfileSaving(false);
    }
  };

  // Load cars listed by the logged-in owner
  const loadOwnerCars = async () => {
    if (!loggedInUser || loggedInUser.role !== "owner") return;

    setOwnerCarsLoading(true);
    setOwnerCarsError("");

    try {
      const response = await apiFetch(
        `${API_BASE}/api/owner/${loggedInUser.user_id}/cars`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to load your cars.");
      }

      setOwnerCars(data.cars || []);

      // Load AI-based suggested prices for all cars listed by this owner.
      try {
        const pricingResponse = await apiFetch(
          `${API_BASE}/api/owner/${loggedInUser.user_id}/suggested-prices`
        );
        const pricingData = await pricingResponse.json();

        if (!pricingResponse.ok || pricingData.status !== "success") {
          throw new Error(pricingData.message || "Unable to load suggested prices.");
        }

        const priceLookup = {};
        (pricingData.cars || []).forEach((item) => {
          priceLookup[item.car_id] = item;
        });
        setOwnerSuggestedPrices(priceLookup);
        setSuggestedPricesError("");
      } catch (pricingError) {
        setOwnerSuggestedPrices({});
        setSuggestedPricesError(pricingError.message);
      }
    } catch (error) {
      setOwnerCarsError(error.message);
    } finally {
      setOwnerCarsLoading(false);
    }
  };

  // Open My Listed Cars page
  const openOwnerCars = () => {
    setCurrentPage("ownerCars");
    loadOwnerCars();
  };

  // Open Add Car page
  const openAddCar = () => {
  setEditingCarId(null);
  setCarName("");
  setCarBrand("");
  setCarModel("");
  setCarType("");
  setRegistrationNumber("");
  setFuelType("");
  setTransmission("");
  setSeatingCapacity("");
  setCarLocation("");
  setCarRent("");
  setNewCarPriceSuggestion(null);
  setNewCarPriceError("");
  setCarMessage("");
  setOwnerCarsError("");
  setCurrentPage("addCar");
};
// Open Edit Car page
const openEditCar = (car) => {
  setEditingCarId(car.car_id);

  setCarName(car.car_name || "");
  setCarBrand(car.brand || "");
  setCarModel(car.model || "");
  setCarType(car.car_type || "");
  setRegistrationNumber(car.registration_number || "");
  setFuelType(car.fuel_type || "");
  setTransmission(car.transmission || "");
  setSeatingCapacity(car.seating_capacity || "");
  setCarLocation(car.location || "");
  setCarRent(car.rent_per_day || "");
  setCarAvailability(car.availability_status === "unavailable" ? "unavailable" : "available");
  setNewCarPriceSuggestion(null);
  setNewCarPriceError("");

  setCarMessage("");
  setCurrentPage("addCar");
};
  // Submit new car details
  
  // Get a district-wise rental price suggestion before listing a new car.
  const handleGetNewCarPriceSuggestion = async () => {
    setNewCarPriceError("");
    setNewCarPriceSuggestion(null);

    if (!carLocation.trim()) {
      setNewCarPriceError("Enter the car location first.");
      return;
    }
    if (!carType && !carBrand.trim() && !carModel.trim()) {
      setNewCarPriceError("Enter the car type, brand or model to find similar cars.");
      return;
    }

    setNewCarPriceLoading(true);
    try {
      const response = await apiFetch(`${API_BASE}/api/owner/new-car-price-suggestion`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          location: carLocation.trim(),
          car_type: carType,
          brand: carBrand.trim(),
          model: carModel.trim(),
          fuel_type: fuelType,
          transmission: transmission,
          seating_capacity: seatingCapacity ? Number(seatingCapacity) : null,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to get a price suggestion.");
      setNewCarPriceSuggestion(data);
    } catch (error) {
      setNewCarPriceError(error.message || "Unable to get a price suggestion.");
    } finally {
      setNewCarPriceLoading(false);
    }
  };

  const useNewCarSuggestedPrice = () => {
    if (newCarPriceSuggestion?.suggested_price) {
      setCarRent(String(newCarPriceSuggestion.suggested_price));
      setCarMessage("");
    }
  };

  const handleAddCar = async (e) => {
  e.preventDefault();

  setCarMessage("");
  setOwnerCarsError("");

  if (!carName.trim() || !registrationNumber.trim() || !carRent) {
    setCarMessage("Please fill in all required fields.");
    return;
  }

  if (Number(carRent) <= 0) {
    setCarMessage("Enter a valid rental amount.");
    return;
  }

  setCarSubmitting(true);

  try {
    const response = await apiFetch(
      editingCarId
        ? `${API_BASE}/api/cars/${editingCarId}`
        : `${API_BASE}/api/cars`,
      {
        method: editingCarId ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          owner_id: loggedInUser.user_id,
          car_name: carName.trim(),
          brand: carBrand.trim(),
          model: carModel.trim(),
          car_type: carType,
          registration_number: registrationNumber.trim(),
          fuel_type: fuelType,
          transmission: transmission,
          seating_capacity: seatingCapacity
            ? Number(seatingCapacity)
            : null,
          location: carLocation.trim(),
          rent_per_day: Number(carRent),
          availability_status: editingCarId ? carAvailability : undefined,
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || data.message || "Unable to save car.");
    }

    setCarMessage(
      editingCarId
        ? "Car updated successfully!"
        : "Car listed successfully!"
    );

    setEditingCarId(null);

    setCarName("");
    setCarBrand("");
    setCarModel("");
    setCarType("");
    setRegistrationNumber("");
    setFuelType("");
    setTransmission("");
    setSeatingCapacity("");
    setCarLocation("");
    setCarRent("");

    const carsResponse = await apiFetch(`${API_BASE}/api/cars`);
    const carsData = await carsResponse.json();
    const carList = Array.isArray(carsData)
      ? carsData
      : carsData.cars || [];

    setCars(carList);
    setFilteredCars(carList);

    await loadOwnerCars();
    setCurrentPage("ownerCars");
  } catch (error) {
    setCarMessage(error.message);
  } finally {
    setCarSubmitting(false);
  }
};

const handleApplySuggestedPrice = async (car, suggestedPrice) => {
  const newPrice = Math.round(Number(suggestedPrice));
  if (
    !window.confirm(
      `Change the rent of ${car.car_name} to ₹${newPrice.toLocaleString("en-IN")} / day? New bookings will use this price.`
    )
  ) {
    return;
  }

  setOwnerCarsError("");
  setCarMessage("");

  try {
    const response = await apiFetch(
      `${API_BASE}/api/cars/${car.car_id}/apply-suggested-price`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner_id: loggedInUser.user_id }),
      }
    );
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to apply the suggested price.");
    }

    setCarMessage(
      `Price updated to ₹${Number(data.new_price).toLocaleString("en-IN")} / day.`
    );
    await loadOwnerCars();

    const carsResponse = await apiFetch(`${API_BASE}/api/cars`);
    const carsData = await carsResponse.json();
    const carList = Array.isArray(carsData) ? carsData : carsData.cars || [];
    setCars(carList);
    setFilteredCars(carList);
  } catch (error) {
    setOwnerCarsError(error.message);
  }
};

const handleDeleteCar = async (carId) => {
  if (!window.confirm("Are you sure you want to delete this car?")) {
    return;
  }

  setOwnerCarsError("");
  setCarMessage("");

  try {
    const response = await apiFetch(
      `${API_BASE}/api/cars/${carId}`,
      {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          owner_id: loggedInUser.user_id,
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to delete car.");
    }

    setCarMessage("Car deleted successfully!");

    await loadOwnerCars();

    const carsResponse = await apiFetch(`${API_BASE}/api/cars`);
    const carsData = await carsResponse.json();
    const carList = Array.isArray(carsData)
      ? carsData
      : carsData.cars || [];

    setCars(carList);
    setFilteredCars(carList);
  } catch (error) {
    setOwnerCarsError(error.message);
  }
};
  // Owner confirms a manual payment after receiving it from the customer.
  const handlePaymentUpdate = async (booking) => {
    setUpdatingPaymentId(booking.booking_id);
    setPaymentMessage("");
    setPaymentError("");
    try {
      const response = await apiFetch(
        `${API_BASE}/api/owner/${loggedInUser.user_id}/payments/${booking.booking_id}`,
        {
          method: "PUT",
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update payment.");
      setPaymentMessage(data.message || "Payment updated successfully.");
      await loadOwnerBookings();
    } catch (error) {
      setPaymentError(error.message);
    } finally {
      setUpdatingPaymentId(null);
    }
  };

  // Confirm or reject booking
  const handleBookingStatus = async (bookingId, action) => {
    const actionText = action === "confirm" ? "confirm" : "reject";

    const shouldContinue = window.confirm(
      `Are you sure you want to ${actionText} booking #${bookingId}?`
    );

    if (!shouldContinue) return;

    setUpdatingBookingId(bookingId);
    setOwnerBookingsMessage("");
    setOwnerBookingsError("");

    try {
      const response = await apiFetch(
        `${API_BASE}/api/bookings/${bookingId}/${action}`,
        {
          method: "PUT",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || `Could not ${actionText} booking.`
        );
      }

      setOwnerBookingsMessage(
        data.message || `Booking #${bookingId} ${actionText}ed successfully.`
      );

      await loadOwnerBookings();
    } catch (error) {
      setOwnerBookingsError(error.message);
    } finally {
      setUpdatingBookingId(null);
    }
  };

  // Load customer booking history
  const loadCustomerBookings = async () => {
    if (!loggedInUser || loggedInUser.role !== "customer") {
      return;
    }

    setCustomerBookingsLoading(true);
    setCustomerBookingsError("");

    try {
      const response = await apiFetch(
        `${API_BASE}/api/customer/${loggedInUser.user_id}/bookings`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Could not load your bookings."
        );
      }

      setCustomerBookings(
        Array.isArray(data) ? data : data.bookings || []
      );
    } catch (error) {
      setCustomerBookingsError(error.message);
    } finally {
      setCustomerBookingsLoading(false);
    }
  };

  // Submit a review for a completed booking
  const handleReviewSubmit = async (bookingId) => {
    if (!loggedInUser || loggedInUser.role !== "customer") return;

    setReviewMessage("");
    setReviewSubmitting(true);

    try {
      const response = await apiFetch(`${API_BASE}/api/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          booking_id: bookingId,
          customer_id: loggedInUser.user_id,
          rating: reviewRating,
          comments: reviewComments.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to submit your review.");
      }

      setCustomerBookings((previousBookings) =>
        previousBookings.map((booking) =>
          Number(booking.booking_id) === Number(bookingId)
            ? {
                ...booking,
                review_id: data.review_id,
                review_rating: reviewRating,
                review_comments: reviewComments.trim(),
              }
            : booking
        )
      );

      setReviewBookingId(null);
      setReviewRating(5);
      setReviewComments("");
      setReviewMessage("Review submitted successfully!");
    } catch (error) {
      setReviewMessage(error.message);
    } finally {
      setReviewSubmitting(false);
    }
  };

  // Load platform-wide customer reviews (public page)
  const loadPublicReviews = async () => {
    setReviewsLoading(true);
    setReviewsError("");
    try {
      const response = await apiFetch(`${API_BASE}/api/reviews`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not load reviews.");
      }
      setPublicReviews(data.reviews || []);
      setReviewsSummary(data.summary || { average_rating: 0, total_reviews: 0 });
    } catch (error) {
      setReviewsError(error.message || "Could not connect to the review service.");
    } finally {
      setReviewsLoading(false);
    }
  };

  const openReviewsPage = () => {
    setCurrentPage("reviews");
    loadPublicReviews();
  };

  // Open customer booking history
  const openCustomerBookings = () => {
    if (!loggedInUser || loggedInUser.role !== "customer") {
      alert("Please login with a customer account.");
      return;
    }

    setCurrentPage("customerBookings");
    loadCustomerBookings();
  };

  // Load notifications for the currently logged-in customer or owner
  const loadNotifications = async () => {
    if (!loggedInUser?.user_id) return;
    setNotificationsLoading(true);
    setNotificationsError("");
    try {
      const response = await apiFetch(`${API_BASE}/api/notifications/${loggedInUser.user_id}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load notifications.");
      setNotifications(data.notifications || []);
    } catch (error) {
      setNotificationsError(error.message || "Unable to load notifications.");
    } finally {
      setNotificationsLoading(false);
    }
  };

  const unreadCount = notifications.filter((item) => !item.is_read).length;

  const markNotificationRead = async (notificationId) => {
    try {
      const response = await apiFetch(
        `${API_BASE}/api/notifications/${notificationId}/read`,
        { method: "PUT" }
      );
      if (!response.ok) return;
      setNotifications((previous) =>
        previous.map((item) =>
          item.notification_id === notificationId ? { ...item, is_read: 1 } : item
        )
      );
    } catch {
      /* the badge simply stays until the next refresh */
    }
  };

  const openNotifications = () => {
    if (!loggedInUser) return;
    setCurrentPage("notifications");
    loadNotifications();
  };

  // Load role-based analytics for the logged-in user
  const loadAnalytics = async () => {
    if (!loggedInUser?.user_id) return;
    setAnalyticsLoading(true);
    setAnalyticsError("");
    try {
      const response = await apiFetch(`${API_BASE}/api/analytics/${loggedInUser.user_id}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load analytics.");
      setAnalyticsData(data);

      if (data.role === "owner") {
        try {
          const insightsResponse = await apiFetch(`${API_BASE}/api/demand-insights`);
          const insightsData = await insightsResponse.json();
          setDemandInsights(insightsResponse.ok ? insightsData : null);
        } catch {
          setDemandInsights(null);
        }
      }
    } catch (error) {
      setAnalyticsError(error.message || "Unable to load analytics.");
    } finally {
      setAnalyticsLoading(false);
    }
  };

  const openAnalytics = () => {
    if (!loggedInUser) {
      alert("Please login to view analytics.");
      return;
    }
    setCurrentPage("analytics");
    loadAnalytics();
  };

  const hasSavedCustomerPreferences = Boolean(
    customerPreference.preferred_car_type ||
    customerPreference.preferred_fuel_type ||
    customerPreference.budget_per_day !== "" ||
    customerPreference.preferred_location
  );

  // Render a simple responsive pie chart for analytics
  const renderPieChart = (title, chartItems) => {
    const total = chartItems.reduce((sum, item) => sum + Math.max(0, Number(item.value) || 0), 0);
    let currentAngle = 0;
    const gradientStops = chartItems.map((item) => {
      const start = currentAngle;
      currentAngle += total > 0 ? (Math.max(0, Number(item.value) || 0) / total) * 100 : 0;
      return `${item.color} ${start}% ${currentAngle}%`;
    }).join(", ");

    return (
      <article style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "16px", padding: "24px", marginTop: "24px", boxShadow: "0 4px 14px rgba(15,23,42,0.04)" }}>
        <h3 style={{ margin: "0 0 22px", color: "#1e293b" }}>{title}</h3>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "34px", flexWrap: "wrap" }}>
          <div role="img" aria-label={`${title}: ${chartItems.map((item) => `${item.label} ${item.value}`).join(", ")}`} style={{ width: "190px", height: "190px", borderRadius: "50%", background: total > 0 ? `conic-gradient(${gradientStops})` : "#e2e8f0", flexShrink: 0, position: "relative" }}>
            <div style={{ position: "absolute", inset: "27%", borderRadius: "50%", background: "#ffffff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
              <strong style={{ fontSize: "28px", color: "#0f172a" }}>{total}</strong>
              <span style={{ fontSize: "12px", color: "#64748b" }}>Total</span>
            </div>
          </div>
          <div style={{ display: "grid", gap: "13px", minWidth: "190px" }}>
            {chartItems.map((item) => (
              <div key={item.label} style={{ display: "flex", alignItems: "center", gap: "10px", color: "#475569", fontSize: "14px" }}>
                <span style={{ width: "12px", height: "12px", borderRadius: "3px", background: item.color, flexShrink: 0 }} />
                <span style={{ flex: 1 }}>{item.label}</span>
                <strong style={{ color: "#0f172a" }}>{item.value}</strong>
              </div>
            ))}
            {total === 0 && <span style={{ color: "#64748b", fontSize: "13px" }}>No booking data available yet.</span>}
          </div>
        </div>
      </article>
    );
  };

  // Simple horizontal bars for booking counts
  const renderDemandBars = (items, labelKey) => {
    const maxValue = Math.max(1, ...items.map((item) => item.bookings));
    return (
      <div style={{ display: "grid", gap: "8px" }}>
        {items.map((item) => (
          <div key={item[labelKey]} style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "13px", color: "#475569" }}>
            <span style={{ width: "88px" }}>{item[labelKey]}</span>
            <div style={{ flex: 1, background: "#e2e8f0", borderRadius: "6px", height: "14px" }}>
              <div style={{ width: `${(item.bookings / maxValue) * 100}%`, background: "#2563eb", height: "100%", borderRadius: "6px" }} />
            </div>
            <strong style={{ width: "34px", textAlign: "right", color: "#0f172a" }}>{item.bookings}</strong>
          </div>
        ))}
      </div>
    );
  };

  // Logout
  const handleLogout = () => {
    window.sessionStorage.removeItem("intellirent_token");
    window.sessionStorage.removeItem("intellirent_user");
    setLoggedInUser(null);
    setDemandInsights(null);
    setCurrentPage("home");
    setSelectedCar(null);
    setOwnerBookings([]);
    setCustomerBookings([]);
    setNotifications([]);
    setCustomerRecommendations([]);
    setWishlistCars([]);
    setWishlistError("");
    setRecommendationsError("");
    setOwnerBookingsMessage("");
    alert("You have logged out.");
  };

  // Keep the logged-in user in sessionStorage so a page refresh does not log out.
  useEffect(() => {
    try {
      if (loggedInUser) {
        window.sessionStorage.setItem("intellirent_user", JSON.stringify(loggedInUser));
      } else {
        window.sessionStorage.removeItem("intellirent_user");
      }
    } catch {
      /* storage unavailable: the session just will not survive a refresh */
    }
  }, [loggedInUser]);

  // After a refresh, reload the data of the restored user.
  useEffect(() => {
    if (!loggedInUser) return;
    if (loggedInUser.role === "owner") {
      loadOwnerBookings();
      loadOwnerCars();
    } else {
      loadCustomerPreferences(loggedInUser.user_id);
      loadCustomerRecommendations(loggedInUser.user_id);
      loadWishlist(loggedInUser.user_id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The token expires after 12 hours: send the user back to the login page.
  useEffect(() => {
    const handleExpired = () => {
      setLoggedInUser(null);
      setSelectedCar(null);
      setAuthMessage("Your session expired. Please log in again.");
      setCurrentPage("login");
    };
    window.addEventListener("intellirent-session-expired", handleExpired);
    return () => window.removeEventListener("intellirent-session-expired", handleExpired);
  }, []);

  // Load notifications after login / refresh so the unread badge is correct.
  useEffect(() => {
    if (loggedInUser?.user_id) {
      loadNotifications();
    } else {
      setNotifications([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedInUser?.user_id]);

  // Load cars
  useEffect(() => {
    apiFetch(`${API_BASE}/api/cars`)
      .then((response) => {
        if (!response.ok) {
          throw new Error("Unable to load cars");
        }
        return response.json();
      })
      .then((data) => {
        const carList = Array.isArray(data)
          ? data
          : data.cars || [];

        setCars(carList);
        setFilteredCars(carList);
        setLoading(false);
      })
      .catch(() => {
        setError("Could not connect to the car database.");
        setLoading(false);
      });
  }, []);

  return (
    <div className="home-container">
      {/* Top header: brand on left, authentication / user details on right */}
      <nav className="navbar">
        <h2 onClick={() => setCurrentPage(loggedInUser?.role === "owner" ? (ownerCars.length > 0 ? "ownerBookings" : "ownerCars") : "home")}>
          Intelli<span>Rent.</span>
        </h2>
        <div className="header-actions">
          {loggedInUser ? (
            <>
              <span className="welcome-user">Welcome, {loggedInUser.name}</span>
              <button className="header-logout" onClick={handleLogout}>Logout</button>
            </>
          ) : (
            <>
              <button onClick={openReviewsPage}>★ Reviews</button>
              <button onClick={() => setCurrentPage("about")}>About</button>
              <button onClick={() => { setAuthMessage(""); setCurrentPage("login"); }}>Login</button>
              <button className="nav-btn" onClick={() => { setAuthMessage(""); setCurrentPage("register"); }}>Sign Up</button>
            </>
          )}
          {loggedInUser && (
            <button className="mobile-menu-toggle" aria-label="Toggle navigation menu" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)}>
              ☰
            </button>
          )}
        </div>
      </nav>

      <div className={loggedInUser ? `app-shell ${sidebarOpen ? "sidebar-open" : ""}` : "app-shell public-shell"}>
        {loggedInUser && (
          <>
            <button className="sidebar-backdrop" aria-label="Close navigation menu" onClick={() => setSidebarOpen(false)} />
            <aside className="app-sidebar">
              <div className="sidebar-heading">{loggedInUser.role === "owner" ? "OWNER MENU" : "CUSTOMER MENU"}</div>
              {loggedInUser.role === "customer" ? (
                <>
                  <button className={currentPage === "home" ? "active" : ""} onClick={() => { setCurrentPage("home"); setSidebarOpen(false); }}>⌂ <span>Home</span></button>
                  <button onClick={() => { setCurrentPage("home"); setShowAllCars(true); setSidebarOpen(false); setTimeout(() => document.getElementById("featured")?.scrollIntoView({ behavior: "smooth" }), 120); }}>🚗 <span>Explore Cars</span></button>
                  <button className={currentPage === "customerPreferences" ? "active" : ""} onClick={() => { openCustomerPreferences(); setSidebarOpen(false); }}>♡ <span>My Preferences</span></button>
                  <button className={currentPage === "wishlist" ? "active" : ""} onClick={() => { loadWishlist(); setCurrentPage("wishlist"); setSidebarOpen(false); }}>♥ <span>Wishlist</span></button>
                  <button className={currentPage === "customerBookings" ? "active" : ""} onClick={() => { openCustomerBookings(); setSidebarOpen(false); }}>▣ <span>My Bookings</span></button>
                </>
              ) : (
                <>
                  <button className={currentPage === "ownerBookings" ? "active" : ""} onClick={() => { openOwnerBookings(); setSidebarOpen(false); }}>▣ <span>Booking Requests</span></button>
                  <button className={currentPage === "ownerCars" ? "active" : ""} onClick={() => { openOwnerCars(); setSidebarOpen(false); }}>🚗 <span>My Cars</span></button>
                  <button className={currentPage === "ownerProfile" ? "active" : ""} onClick={() => { openOwnerProfile(); setSidebarOpen(false); }}>♙ <span>My Profile</span></button>
                </>
              )}
              <div className="sidebar-divider" />
              <button className={currentPage === "notifications" ? "active" : ""} onClick={() => { openNotifications(); setSidebarOpen(false); }}>♧ <span>Notifications</span>{unreadCount > 0 && <em className="notif-badge">{unreadCount}</em>}</button>
              <button className={currentPage === "analytics" ? "active" : ""} onClick={() => { openAnalytics(); setSidebarOpen(false); }}>▥ <span>Analytics</span></button>
              <button className={currentPage === "reviews" ? "active" : ""} onClick={() => { openReviewsPage(); setSidebarOpen(false); }}>★ <span>Reviews</span></button>
              <button className={currentPage === "about" ? "active" : ""} onClick={() => { setCurrentPage("about"); setSidebarOpen(false); }}>ⓘ <span>About</span></button>
            </aside>
          </>
        )}
        <main className="app-main-content">
      {/* Homepage */}
      {currentPage === "home" ? (
        <>
          {!loggedInUser && (
            <section className="hero">
            <div className="hero-content">
              <span className="hero-tag">SMARTER WAY TO TRAVEL</span>

              <h1>
                Find Your Drive.<br />
                <span>Own Your Journey.</span>
              </h1>

              <p>
                Discover amazing cars from local owners.
                Book your perfect ride with ease, comfort and confidence.
              </p>

              <div className="hero-buttons">
                {loggedInUser?.role !== "owner" && (
  <button
    onClick={() => {
      setShowAllCars(true);
      setTimeout(() => document.getElementById("featured")?.scrollIntoView({ behavior: "smooth" }), 50);
    }}
  >
    Explore Cars →
  </button>
)}
                {loggedInUser?.role === "owner" && (
                  <button
                    className="secondary-btn"
                    onClick={openAddCar}
                  >
                    List Your Car
                  </button>
                )}
              </div>

              <div className="hero-stats">
                <div>
                  <strong>Easy</strong>
                  <small>Booking Process</small>
                </div>

                <div>
                  <strong>Smart</strong>
                  <small>Car Recommendations</small>
                </div>

                <div>
                  <strong>Fair</strong>
                  <small>Dynamic Pricing</small>
                </div>
              </div>
            </div>

            <div className="hero-visual">
              <div className="visual-circle"></div>
              <div className="car-icon">🚘</div>

              <div className="floating-card">
                <span>✦ Smart Rental</span>
                <strong>Your next journey starts here.</strong>
              </div>
            </div>
          </section>

          )}

          {/* Personalised Intelligent Car Recommendations */}
          {/* Hidden while a location/date search is active so other cities never appear in the results */}
          {loggedInUser?.role === "customer" && (preferencesLoading || hasSavedCustomerPreferences) && !hasSearched && (
            <section
              id="recommendations"
              className="featured-section"
              style={{ paddingTop: "35px", paddingBottom: "35px", background: "#f8fafc" }}
            >
              <h2>Recommended For You</h2>
              <p className="section-subtitle">
                Cars matched to your preferred car type, fuel, location and daily budget.
              </p>

              {recommendationsLoading ? (
                <p style={{ textAlign: "center" }}>Finding cars that match your preferences...</p>
              ) : recommendationsError ? (
                <p style={{ textAlign: "center", color: "#b45309" }}>{recommendationsError}</p>
              ) : customerRecommendations.length > 0 ? (
                <div className="car-grid">
                  {customerRecommendations.map((car) => (
                    <div className="car-card" key={`recommended-${car.car_id}`}>
                      <div className="car-placeholder">✨</div>
                      <div className="car-details">
                        <h3>{car.car_name}</h3>
                        <p>{car.brand} · {car.car_type}</p>
                        <p>{car.location} · {car.fuel_type}</p>
                        <p style={{ color: "#b7791f", fontSize: "14px", margin: "6px 0" }}>★ {Number(car.average_rating || 0).toFixed(1)} <span style={{ color: "#64748b" }}>({car.review_count || 0} reviews)</span></p>
                        <div className="car-bottom">
                          <strong>₹{Number(car.rent_per_day).toLocaleString("en-IN")} / day</strong>
                          <span>{car.recommendation_score}% match</span>
                        </div>
                        <p style={{ fontSize: "13px", color: "#475569", lineHeight: 1.5, margin: "10px 0" }}>
                          {car.match_reasons?.length
                            ? `Matched: ${car.match_reasons.join(", ")}`
                            : "Suggested based on available cars."}
                        </p>
                        <button onClick={() => handleBookNow(car)}>Book Now</button>
                        <button type="button" className="secondary-btn" style={{ marginTop: "8px" }} onClick={() => toggleWishlist(car)}>
                          {wishlistCars.some((item) => Number(item.car_id) === Number(car.car_id)) ? "♥ Remove from Wishlist" : "♡ Add to Wishlist"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ textAlign: "center" }}>No matching cars are available right now.</p>
              )}
            </section>
          )}

          {/* Let customers with saved preferences optionally expand the full car list */}
          {loggedInUser?.role === "customer" && hasSavedCustomerPreferences && !preferencesLoading && !hasSearched && (
            <div style={{ textAlign: "center", padding: "8px 20px 28px", background: "#f8fafc" }}>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  const nextState = !showAllCars;
                  setShowAllCars(nextState);
                  if (nextState) {
                    setTimeout(() => document.getElementById("featured")?.scrollIntoView({ behavior: "smooth" }), 50);
                  }
                }}
                aria-expanded={showAllCars}
                aria-controls="featured"
              >
                {showAllCars ? "Show Less ↑" : "Want to explore more cars? Explore Cars ↓"}
              </button>
            </div>
          )}

          {/* Search section */}
          <section className="search-section">
            <h2>Find a car for your next trip</h2>

            <div className="search-box">
              <div>
                <label>Pickup Location</label>
                <LocationInput
                  placeholder="Enter your city"
                  value={searchLocation}
                  onChange={setSearchLocation}
                />
              </div>

              <div>
                <label>Pickup Date</label>
                <input
                  type="date"
                  min={today}
                  value={pickupDate}
                  onChange={(e) => {
                    setPickupDate(e.target.value);

                    if (returnDate && returnDate <= e.target.value) {
                      setReturnDate("");
                    }
                  }}
                />
              </div>

              <div>
                <label>Return Date</label>
                <input
                  type="date"
                  min={pickupDate || today}
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                />
              </div>

              <button onClick={handleSearch}>Search Cars</button>
            </div>
            <div style={{ maxWidth: "1100px", margin: "18px auto 0", padding: "18px", background: "#fff", border: "1px solid #e2e8f0", borderRadius: "14px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px", textAlign: "left" }}>
              <div><label>Car Type</label><select value={filterCarType} onChange={(e) => setFilterCarType(e.target.value)}><option value="">All types</option><option>SUV</option><option>Sedan</option><option>Hatchback</option><option>MUV</option><option>Luxury</option></select></div>
              <div><label>Fuel Type</label><select value={filterFuelType} onChange={(e) => setFilterFuelType(e.target.value)}><option value="">All fuels</option><option>Petrol</option><option>Diesel</option><option>Electric</option><option>Hybrid</option><option>CNG</option></select></div>
              <div><label>Transmission</label><select value={filterTransmission} onChange={(e) => setFilterTransmission(e.target.value)}><option value="">Any</option><option>Manual</option><option>Automatic</option></select></div>
              <div><label>Minimum seats</label><select value={filterSeats} onChange={(e) => setFilterSeats(e.target.value)}><option value="">Any</option><option value="4">4+</option><option value="5">5+</option><option value="6">6+</option><option value="7">7+</option></select></div>
              <div><label>Min ₹ / day</label><input type="number" min="0" placeholder="0" value={filterMinPrice} onChange={(e) => setFilterMinPrice(e.target.value)} /></div>
              <div><label>Max ₹ / day</label><input type="number" min="0" placeholder="No limit" value={filterMaxPrice} onChange={(e) => setFilterMaxPrice(e.target.value)} /></div>
              <div><label>Sort by</label><select value={sortCarsBy} onChange={(e) => setSortCarsBy(e.target.value)}><option value="price_low">Price: Low to High</option><option value="price_high">Price: High to Low</option><option value="rating">Highest Rated</option><option value="newest">Newest Listed</option></select></div>
            </div>
            <p style={{ textAlign: "center", color: "#64748b", fontSize: "13px", marginTop: "8px" }}>Choose filters and dates, then select Search Cars to apply them.</p>
          </section>


          {/* Customers without saved preferences see all cars by default; others expand on request */}
          {!(loggedInUser?.role === "customer" && (preferencesLoading || hasSavedCustomerPreferences) && !showAllCars) && (
          <section className="featured-section" id="featured">
            <h2>Explore Our Cars</h2>

            <p className="section-subtitle">
              {hasSearched
                ? `Showing cars available${searchLocation.trim() ? ` in "${searchLocation.trim()}"` : ""} from ${pickupDate} to ${returnDate}.`
                : "Find the right car for your next journey."}
            </p>

            {hasSearched && (
              <div style={{ textAlign: "center", marginBottom: "18px" }}>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    setHasSearched(false);
                    setSearchLocation("");
                    setFilterCarType(""); setFilterFuelType(""); setFilterTransmission("");
                    setFilterSeats(""); setFilterMinPrice(""); setFilterMaxPrice(""); setSortCarsBy("price_low");
                    setFilteredCars(cars);
                    setShowAllCars(false);
                  }}
                >
                  Clear search
                </button>
              </div>
            )}

            {loading && <p>Loading cars...</p>}
            {error && <p>{error}</p>}

            <div className="car-grid">
              {filteredCars.map((car) => (
                <div className="car-card" key={car.car_id}>
                  <div className="car-placeholder">🚗</div>

                  <div className="car-details">
                    <h3>{car.car_name}</h3>

                    <p>{car.brand} · {car.car_type}</p>
                    <p>{car.location} · {car.fuel_type}</p>
                    <p style={{ color: "#b7791f", fontSize: "14px", margin: "6px 0" }}>★ {Number(car.average_rating || 0).toFixed(1)} <span style={{ color: "#64748b" }}>({car.review_count || 0} reviews)</span></p>

                    <div className="car-bottom">
                      <strong>₹{car.rent_per_day} / day</strong>
                      <span>{car.availability_status}</span>
                    </div>
{loggedInUser?.role === "customer" && (
  <>
    <button onClick={() => handleBookNow(car)}>Book Now</button>
    <button type="button" className="secondary-btn" disabled={wishlistBusyCarId === car.car_id} onClick={() => toggleWishlist(car)} style={{ marginTop: "8px" }}>
      {wishlistCars.some((item) => Number(item.car_id) === Number(car.car_id)) ? "♥ Remove from Wishlist" : "♡ Add to Wishlist"}
    </button>
  </>
)}

{!loggedInUser && (
  <button onClick={() => handleBookNow(car)}>
    Login to Book
  </button>
)}
                  </div>
                </div>
              ))}
            </div>

            {!loading && !error && filteredCars.length === 0 && (
              <p>
                {hasSearched
                  ? "No cars available for your selected location and dates."
                  : "No cars available currently."}
              </p>
            )}
          </section>
          )}
        </>
      ) : currentPage === "wishlist" ? (
        <section className="featured-section" style={{ padding: "55px 20px", minHeight: "70vh", background: "#f8fafc" }}>
          <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: "28px" }}><p style={{ color: "#2563eb", fontWeight: 700, letterSpacing: "2px" }}>SAVED CARS</p><h2>My Wishlist</h2><p className="section-subtitle">Cars you have saved for later.</p></div>
            {wishlistError && <p style={{ color: "#b91c1c", textAlign: "center" }}>{wishlistError}</p>}
            {wishlistLoading ? <p style={{ textAlign: "center" }}>Loading wishlist...</p> : wishlistCars.length ? (
              <div className="car-grid">{wishlistCars.map((car) => (
                <div className="car-card" key={`wishlist-${car.car_id}`}><div className="car-placeholder">🚗</div><div className="car-details"><h3>{car.car_name}</h3><p>{car.brand} · {car.car_type}</p><p>{car.location} · {car.fuel_type}</p><p style={{ color: "#b7791f" }}>★ {Number(car.average_rating || 0).toFixed(1)} <span style={{ color: "#64748b" }}>({car.review_count || 0} reviews)</span></p><div className="car-bottom"><strong>₹{Number(car.rent_per_day).toLocaleString("en-IN")} / day</strong><span>{car.availability_status}</span></div><button onClick={() => handleBookNow(car)} disabled={car.availability_status !== "available"}>Book Now</button><button type="button" className="secondary-btn" style={{ marginTop: "8px" }} onClick={() => toggleWishlist(car)}>♥ Remove from Wishlist</button></div></div>
              ))}</div>
            ) : <p style={{ textAlign: "center", padding: "30px" }}>Your wishlist is empty. Explore cars and tap “Add to Wishlist”.</p>}
            <div style={{ textAlign: "center", marginTop: "28px" }}><button onClick={() => { setCurrentPage("home"); setShowAllCars(true); }}>Explore Cars</button></div>
          </div>
        </section>
      ) : currentPage === "reviews" ? (
        /* Public platform-wide reviews page */
        <section className="featured-section" style={{ paddingTop: "55px", paddingBottom: "65px", minHeight: "70vh" }}>
          <div style={{ maxWidth: "1000px", margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: "30px" }}>
              <p style={{ color: "#2563eb", fontWeight: 700, letterSpacing: "2px", textTransform: "uppercase" }}>Customer Feedback</p>
              <h2 style={{ fontSize: "clamp(28px, 4vw, 42px)", marginBottom: "10px" }}>Reviews & Ratings</h2>
              <p className="section-subtitle">See what customers say about their completed IntelliRent trips.</p>
            </div>

            <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: "16px", padding: "24px", textAlign: "center", marginBottom: "28px" }}>
              <div style={{ fontSize: "38px", fontWeight: 800, color: "#1d4ed8" }}>
                {Number(reviewsSummary.average_rating || 0).toFixed(1)} / 5
              </div>
              <div style={{ color: "#d69e00", fontSize: "27px", letterSpacing: "3px" }}>
                {"★".repeat(Math.round(Number(reviewsSummary.average_rating || 0)))}{"☆".repeat(5 - Math.round(Number(reviewsSummary.average_rating || 0)))}
              </div>
              <p style={{ margin: "8px 0 0", color: "#475569" }}>{reviewsSummary.total_reviews || 0} customer review(s)</p>
            </div>

            {reviewsLoading ? (
              <p className="booking-empty-message" style={{ textAlign: "center" }}>Loading customer reviews...</p>
            ) : reviewsError ? (
              <p className="booking-page-error" style={{ textAlign: "center" }}>{reviewsError}</p>
            ) : publicReviews.length === 0 ? (
              <p className="booking-empty-message" style={{ textAlign: "center" }}>No customer reviews yet. Completed-trip reviews will appear here.</p>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "18px" }}>
                {publicReviews.map((review) => (
                  <article key={review.review_id} style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "14px", padding: "22px", boxShadow: "0 4px 14px rgba(15, 23, 42, 0.05)" }}>
                    <div style={{ color: "#d69e00", fontSize: "22px", letterSpacing: "2px" }}>
                      {"★".repeat(Number(review.rating || 0))}{"☆".repeat(5 - Number(review.rating || 0))}
                    </div>
                    <p style={{ color: "#334155", lineHeight: 1.7, minHeight: "48px" }}>{review.comments || "Customer shared a rating without a comment."}</p>
                    <div style={{ borderTop: "1px solid #e2e8f0", paddingTop: "12px", display: "flex", justifyContent: "space-between", gap: "10px", color: "#64748b", fontSize: "13px" }}>
                      <strong style={{ color: "#1e293b" }}>{review.customer_name || "IntelliRent Customer"}</strong>
                      <span>{review.review_date ? String(review.review_date).slice(0, 10) : ""}</span>
                    </div>
                    <span style={{ display: "inline-block", marginTop: "12px", color: "#15803d", fontSize: "12px", fontWeight: 700 }}>✓ Verified completed trip</span>
                  </article>
                ))}
              </div>
            )}

            <div style={{ textAlign: "center", marginTop: "30px" }}>
              <button onClick={() => setCurrentPage(loggedInUser?.role === "owner" ? "ownerCars" : "home")}>← Back</button>
            </div>
          </div>
        </section>
      ) : currentPage === "notifications" ? (
        <section className="featured-section" style={{ padding: "55px 20px", minHeight: "70vh", background: "#f8fafc" }}>
          <div style={{ maxWidth: "850px", margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: "30px" }}>
              <p style={{ color: "#2563eb", fontWeight: 700, letterSpacing: "2px", textTransform: "uppercase" }}>Updates</p>
              <h2 style={{ fontSize: "clamp(28px, 4vw, 40px)", marginBottom: "8px" }}>Notifications</h2>
              <p className="section-subtitle">Stay updated on your IntelliRent booking activities. A red dot marks unread notifications; click one to mark it as read.</p>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "18px" }}>
              <button onClick={loadNotifications} disabled={notificationsLoading}>{notificationsLoading ? "Refreshing..." : "Refresh"}</button>
            </div>
            {notificationsError && <p style={{ color: "#b91c1c", background: "#fee2e2", padding: "12px", borderRadius: "8px" }}>{notificationsError}</p>}
            {notificationsLoading ? (
              <p style={{ textAlign: "center", padding: "35px" }}>Loading notifications...</p>
            ) : notifications.length === 0 ? (
              <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "14px", padding: "35px", textAlign: "center" }}>
                <div style={{ fontSize: "36px", marginBottom: "10px" }}>🔔</div>
                <h3>No notifications yet</h3>
                <p style={{ color: "#64748b" }}>Booking updates will appear here.</p>
              </div>
            ) : (
              <div style={{ display: "grid", gap: "14px" }}>
                {notifications.map((item) => (
                  <article
                    key={item.notification_id}
                    role={item.is_read ? undefined : "button"}
                    tabIndex={item.is_read ? undefined : 0}
                    title={item.is_read ? undefined : "Click to mark as read"}
                    onClick={() => { if (!item.is_read) markNotificationRead(item.notification_id); }}
                    onKeyDown={(e) => { if (!item.is_read && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); markNotificationRead(item.notification_id); } }}
                    style={{ position: "relative", cursor: item.is_read ? "default" : "pointer", background: item.is_read ? "#ffffff" : "#eff6ff", border: "1px solid #e2e8f0", borderRadius: "13px", padding: "18px 36px 18px 20px", boxShadow: "0 3px 12px rgba(15,23,42,0.04)" }}
                  >
                    {!item.is_read && (
                      <span
                        aria-label="Unread notification"
                        style={{ position: "absolute", top: "18px", right: "18px", width: "10px", height: "10px", borderRadius: "50%", background: "#ef4444" }}
                      />
                    )}
                    <p style={{ margin: "0 0 8px", color: "#1e293b", lineHeight: 1.6, fontWeight: item.is_read ? 500 : 700 }}>{item.message}</p>
                    <span style={{ color: "#64748b", fontSize: "13px" }}>{item.created_at ? new Date(item.created_at).toLocaleString("en-IN") : ""}</span>
                  </article>
                ))}
              </div>
            )}
            <div style={{ textAlign: "center", marginTop: "28px" }}>
              <button onClick={() => setCurrentPage(loggedInUser?.role === "owner" ? "ownerCars" : "home")}>← Back</button>
            </div>
          </div>
        </section>
      ) : currentPage === "analytics" ? (
        <section className="featured-section" style={{ padding: "55px 20px", minHeight: "70vh", background: "#f8fafc" }}>
          <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: "30px" }}>
              <p style={{ color: "#2563eb", fontWeight: 700, letterSpacing: "2px", textTransform: "uppercase" }}>IntelliRent Insights</p>
              <h2 style={{ fontSize: "clamp(28px, 4vw, 40px)", marginBottom: "8px" }}>Analytics &amp; Reporting</h2>
              <p className="section-subtitle">A summary of platform activity and rental performance.</p>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "18px" }}>
              <button onClick={loadAnalytics} disabled={analyticsLoading}>{analyticsLoading ? "Refreshing..." : "Refresh Analytics"}</button>
            </div>

            {analyticsError && <p style={{ color: "#b91c1c", background: "#fee2e2", padding: "12px", borderRadius: "8px" }}>{analyticsError}</p>}
            {analyticsLoading && !analyticsData ? (
              <p style={{ textAlign: "center", padding: "35px" }}>Loading analytics...</p>
            ) : analyticsData ? (
              <>
                <h3 style={{ color: "#1e293b", margin: "24px 0 16px" }}>Platform Overview</h3>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "16px" }}>
                  {[
                    { label: "Total Cars", value: analyticsData.platform?.total_cars ?? 0, icon: "🚘" },
                    { label: "Total Bookings", value: analyticsData.platform?.total_bookings ?? 0, icon: "📋" },
                    { label: "Completed Bookings", value: analyticsData.platform?.completed_bookings ?? 0, icon: "✓" },
                    { label: "Overall Rating", value: `${Number(analyticsData.platform?.average_rating || 0).toFixed(1)} / 5`, icon: "★" },
                  ].map((item) => (
                    <article key={item.label} style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "15px", padding: "22px", boxShadow: "0 4px 14px rgba(15,23,42,0.04)" }}>
                      <div style={{ fontSize: "25px", marginBottom: "12px" }}>{item.icon}</div>
                      <p style={{ color: "#64748b", margin: "0 0 8px", fontSize: "14px" }}>{item.label}</p>
                      <strong style={{ color: "#0f172a", fontSize: "29px" }}>{item.value}</strong>
                    </article>
                  ))}
                </div>
                <p style={{ color: "#64748b", fontSize: "13px", textAlign: "right", marginTop: "10px" }}>{analyticsData.platform?.total_reviews ?? 0} verified customer review(s)</p>

                {analyticsData.role === "customer" && renderPieChart("My Booking Status Distribution", [
                  { label: "Completed", value: Number(analyticsData.customer?.completed_bookings || 0), color: "#16a34a" },
                  { label: "Upcoming", value: Number(analyticsData.customer?.upcoming_bookings || 0), color: "#3b82f6" },
                  { label: "Rejected", value: Number(analyticsData.customer?.rejected_bookings || 0), color: "#ef4444" },
                  { label: "Cancelled", value: Number(analyticsData.customer?.cancelled_bookings || 0), color: "#f59e0b" },
                ])}

                {analyticsData.role === "owner" && (
                  <>
                    <h3 style={{ color: "#1e293b", margin: "34px 0 16px" }}>My Rental Performance</h3>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "16px" }}>
                      {[
                        { label: "My Listed Cars", value: analyticsData.owner?.total_cars ?? 0, icon: "🚗" },
                        { label: "My Total Bookings", value: analyticsData.owner?.total_bookings ?? 0, icon: "📑" },
                        { label: "Completed Trips", value: analyticsData.owner?.completed_bookings ?? 0, icon: "✓" },
                        { label: "Pending Requests", value: analyticsData.owner?.pending_bookings ?? 0, icon: "⏳" },
                        { label: "Confirmed Bookings", value: analyticsData.owner?.confirmed_bookings ?? 0, icon: "📅" },
                        { label: "Earnings (Paid)", value: `₹${Number(analyticsData.owner?.total_earnings || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`, icon: "₹" },
                        { label: "My Cars' Rating", value: `${Number(analyticsData.owner?.average_rating || 0).toFixed(1)} / 5`, icon: "★" },
                      ].map((item) => (
                        <article key={item.label} style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "15px", padding: "22px", boxShadow: "0 4px 14px rgba(15,23,42,0.04)" }}>
                          <div style={{ fontSize: "25px", marginBottom: "12px" }}>{item.icon}</div>
                          <p style={{ color: "#64748b", margin: "0 0 8px", fontSize: "14px" }}>{item.label}</p>
                          <strong style={{ color: "#0f172a", fontSize: "27px" }}>{item.value}</strong>
                        </article>
                      ))}
                    </div>
                    {renderPieChart("My Booking Status Distribution", [
                      { label: "Pending", value: Number(analyticsData.owner?.pending_bookings || 0), color: "#f59e0b" },
                      { label: "Confirmed", value: Number(analyticsData.owner?.confirmed_bookings || 0), color: "#3b82f6" },
                      { label: "Completed", value: Number(analyticsData.owner?.completed_bookings || 0), color: "#16a34a" },
                    ])}

                    {demandInsights && (
                      <article style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "16px", padding: "24px", marginTop: "24px", boxShadow: "0 4px 14px rgba(15,23,42,0.04)" }}>
                        <h3 style={{ margin: "0 0 8px", color: "#1e293b" }}>AI Demand Analysis (learned from booking history)</h3>
                        <p style={{ color: "#64748b", fontSize: "14px", marginTop: 0 }}>
                          Analysed {demandInsights.total_bookings_analyzed} booking(s). Suggested prices change automatically as new bookings arrive.
                        </p>
                        {!demandInsights.enough_data ? (
                          <p style={{ color: "#b45309" }}>
                            Not enough booking history yet. At least {demandInsights.min_bookings_needed} bookings are needed before the pattern is trusted.
                          </p>
                        ) : (
                          <>
                            <p style={{ color: "#334155" }}>
                              Busiest day: <strong>{demandInsights.busiest_weekday}</strong> · Busiest month: <strong>{demandInsights.busiest_month}</strong> · Current season: <strong>{demandInsights.current_season}</strong>
                            </p>
                            <h4 style={{ margin: "18px 0 10px", color: "#1e293b" }}>Bookings by pickup day</h4>
                            {renderDemandBars(demandInsights.weekdays, "day")}
                            <h4 style={{ margin: "22px 0 10px", color: "#1e293b" }}>Bookings by month</h4>
                            {renderDemandBars(demandInsights.months, "month")}
                          </>
                        )}
                      </article>
                    )}
                  </>
                )}
              </>
            ) : !analyticsError ? (
              <p style={{ textAlign: "center", padding: "35px" }}>Analytics are not available right now.</p>
            ) : null}

            <div style={{ textAlign: "center", marginTop: "30px" }}>
              <button onClick={() => setCurrentPage(loggedInUser?.role === "owner" ? "ownerCars" : "home")}>← Back</button>
            </div>
          </div>
        </section>
      ) : currentPage === "customerPreferences" ? (
        <section className="featured-section" style={{ padding: "55px 20px", minHeight: "70vh", background: "#f8fafc" }}>
          <div style={{ maxWidth: "650px", margin: "0 auto", background: "#ffffff", padding: "32px", borderRadius: "16px", boxShadow: "0 8px 28px rgba(15,23,42,0.08)" }}>
            <h2 style={{ textAlign: "center", marginBottom: "10px" }}>My Preferences</h2>
            <p className="section-subtitle" style={{ textAlign: "center", marginBottom: "28px" }}>
              Tell us what kind of car you prefer. IntelliRent will use these details to recommend suitable available cars.
            </p>
            {preferencesLoading ? <p>Loading your preferences...</p> : (
              <>
                {hasSavedCustomerPreferences && !preferencesEditing && (
                  <div style={{ border: "1px solid #dbeafe", background: "#f8fbff", borderRadius: "12px", padding: "18px", marginBottom: "20px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "12px" }}>
                      <strong style={{ color: "#1e3a8a" }}>Your saved preferences</strong>
                      <button type="button" className="secondary-btn" onClick={() => { setPreferencesEditing(true); setPreferencesMessage(""); setPreferencesError(""); }}>Edit Preferences</button>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "12px" }}>
                      <div><small style={{ color: "#64748b" }}>Car Type</small><div><strong>{customerPreference.preferred_car_type}</strong></div></div>
                      <div><small style={{ color: "#64748b" }}>Fuel Type</small><div><strong>{customerPreference.preferred_fuel_type}</strong></div></div>
                      <div><small style={{ color: "#64748b" }}>Daily Budget</small><div><strong>₹{Number(customerPreference.budget_per_day).toLocaleString("en-IN")}</strong></div></div>
                      <div><small style={{ color: "#64748b" }}>Location</small><div><strong>{customerPreference.preferred_location}</strong></div></div>
                    </div>
                  </div>
                )}
                {(!hasSavedCustomerPreferences || preferencesEditing) && (
              <form onSubmit={handleSaveCustomerPreferences} style={{ display: "grid", gap: "16px" }}>
                <div>
                  <label>Preferred Car Type</label>
                  <select required value={customerPreference.preferred_car_type} onChange={(e) => setCustomerPreference({ ...customerPreference, preferred_car_type: e.target.value })} style={{ width: "100%", padding: "12px", marginTop: "7px", border: "1px solid #cbd5e1", borderRadius: "8px" }}>
                    <option value="">Select car type</option>
                    <option value="Hatchback">Hatchback</option><option value="Sedan">Sedan</option><option value="SUV">SUV</option><option value="MUV">MUV</option>
                  </select>
                </div>
                <div>
                  <label>Preferred Fuel Type</label>
                  <select required value={customerPreference.preferred_fuel_type} onChange={(e) => setCustomerPreference({ ...customerPreference, preferred_fuel_type: e.target.value })} style={{ width: "100%", padding: "12px", marginTop: "7px", border: "1px solid #cbd5e1", borderRadius: "8px" }}>
                    <option value="">Select fuel type</option>
                    <option value="Petrol">Petrol</option><option value="Diesel">Diesel</option><option value="Electric">Electric</option><option value="CNG">CNG</option>
                  </select>
                </div>
                <div>
                  <label>Maximum Daily Budget (₹)</label>
                  <input required type="number" min="1" step="1" placeholder="Example: 2200" value={customerPreference.budget_per_day} onChange={(e) => setCustomerPreference({ ...customerPreference, budget_per_day: e.target.value })} style={{ width: "100%", padding: "12px", marginTop: "7px", border: "1px solid #cbd5e1", borderRadius: "8px", boxSizing: "border-box" }} />
                </div>
                <div>
                  <label>Preferred Location</label>
                  <LocationInput required placeholder="Enter your preferred city" value={customerPreference.preferred_location} onChange={(v) => setCustomerPreference({ ...customerPreference, preferred_location: v })} style={{ width: "100%", padding: "12px", marginTop: "7px", border: "1px solid #cbd5e1", borderRadius: "8px", boxSizing: "border-box" }} />
                </div>
                {preferencesError && <p style={{ color: "#b91c1c", margin: 0 }}>{preferencesError}</p>}
                {preferencesMessage && <p style={{ color: "#15803d", margin: 0 }}>{preferencesMessage}</p>}
                <button type="submit" disabled={preferencesSaving} style={{ padding: "13px", border: "none", borderRadius: "8px", background: "#2563eb", color: "white", fontWeight: 700, cursor: "pointer" }}>
                  {preferencesSaving ? "Saving..." : "Save Preferences"}
                </button>
              </form>
                )}
                {hasSavedCustomerPreferences && !preferencesEditing && (
                  <div style={{ marginTop: "28px" }}>
                    <h3 style={{ color: "#0f172a", marginBottom: "8px" }}>Recommended For You</h3>
                    <p style={{ color: "#64748b", fontSize: "14px", marginBottom: "18px" }}>Cars matched to your saved preferences.</p>
                    {recommendationsLoading ? (
                      <p>Finding cars that match your preferences...</p>
                    ) : recommendationsError ? (
                      <p style={{ color: "#b45309" }}>{recommendationsError}</p>
                    ) : customerRecommendations.length > 0 ? (
                      <div className="car-grid">
                        {customerRecommendations.map((car) => (
                          <div className="car-card" key={`preference-recommended-${car.car_id}`}>
                            <div className="car-placeholder">✨</div>
                            <div className="car-details">
                              <h3>{car.car_name}</h3>
                              <p>{car.brand} · {car.car_type}</p>
                              <p>{car.location} · {car.fuel_type}</p>
                              <div className="car-bottom">
                                <strong>₹{Number(car.rent_per_day).toLocaleString("en-IN")} / day</strong>
                                <span>{car.recommendation_score}% match</span>
                              </div>
                              <button onClick={() => handleBookNow(car)}>Book Now</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p>No matching cars are available right now.</p>
                    )}
                  </div>
                )}
              </>
            )}
            <div style={{ textAlign: "center", marginTop: "20px" }}>
              <button onClick={() => setCurrentPage("home")}>← Back to Home</button>
            </div>
          </div>
        </section>
      ) : currentPage === "about" ? (
        /* About IntelliRent page */
        <section
          className="featured-section"
          style={{ paddingTop: "55px", paddingBottom: "65px", minHeight: "70vh" }}
        >
          <div style={{ maxWidth: "1050px", margin: "0 auto", textAlign: "center" }}>
            <p style={{ color: "#2563eb", fontWeight: 700, letterSpacing: "2px", textTransform: "uppercase" }}>
              About Us
            </p>
            <h2 style={{ fontSize: "clamp(28px, 4vw, 42px)", marginBottom: "14px" }}>
              About IntelliRent
            </h2>
            <p className="section-subtitle" style={{ maxWidth: "800px", margin: "0 auto 34px", lineHeight: 1.8 }}>
              IntelliRent is an AI-driven Smart Peer-to-Peer Car Rental Platform
              that connects car owners with customers looking for convenient
              and affordable car rentals.
            </p>

            <div
              style={{
                background: "#f8fafc",
                borderRadius: "16px",
                padding: "28px",
                marginBottom: "34px",
                textAlign: "left",
                border: "1px solid #e2e8f0",
              }}
            >
              <h3 style={{ marginTop: 0, color: "#1e293b" }}>What We Do</h3>
              <p style={{ color: "#475569", lineHeight: 1.8, marginBottom: 0 }}>
                The platform allows car owners to list their vehicles for rent
                and enables customers to search, compare, and book available
                cars based on their preferences. IntelliRent brings both sides
                together through a simple and user-friendly digital experience.
              </p>
            </div>

            <h3 style={{ marginBottom: "22px", color: "#1e293b" }}>Key Features</h3>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "18px",
                textAlign: "left",
              }}
            >
              {[
                {
                  title: "Peer-to-Peer Car Rental",
                  description: "Connects car owners and customers directly through one platform.",
                },
                {
                  title: "Dynamic Pricing",
                  description: "Uses vehicle demand information to support smarter rental pricing.",
                },
                {
                  title: "Intelligent Recommendations",
                  description: "Helps customers discover cars based on their preferences and budget.",
                },
                {
                  title: "Booking Management",
                  description: "Allows owners to review, confirm, or reject booking requests.",
                },
                {
                  title: "Notifications",
                  description: "Keeps customers and owners informed about booking activities.",
                },
                {
                  title: "User-Friendly Interface",
                  description: "Provides separate experiences for car owners and customers.",
                },
              ].map((feature) => (
                <div
                  key={feature.title}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: "14px",
                    padding: "22px",
                    boxShadow: "0 4px 14px rgba(15, 23, 42, 0.05)",
                  }}
                >
                  <h4 style={{ color: "#1d4ed8", marginTop: 0, marginBottom: "10px" }}>
                    {feature.title}
                  </h4>
                  <p style={{ color: "#475569", lineHeight: 1.65, margin: 0 }}>
                    {feature.description}
                  </p>
                </div>
              ))}
            </div>

            <div
              style={{
                background: "#eff6ff",
                borderRadius: "16px",
                padding: "28px",
                marginTop: "34px",
              }}
            >
              <h3 style={{ color: "#1e40af", marginTop: 0 }}>Our Goal</h3>
              <p style={{ color: "#334155", lineHeight: 1.8, marginBottom: 0 }}>
                To make car rentals smarter, simpler, and more accessible
                through AI-driven technology.
              </p>
            </div>

            <button
              onClick={() =>
                setCurrentPage(loggedInUser?.role === "owner" ? "ownerCars" : "home")
              }
              style={{ marginTop: "30px" }}
            >
              {loggedInUser?.role === "owner" ? "← Back to My Cars" : "← Back to Home"}
            </button>
          </div>
        </section>
      ) : currentPage === "login" ? (
        /* Login page */
        <section className="auth-section">
          <form className="auth-form" onSubmit={handleLogin}>
            <h2>Welcome Back!</h2>
            <p>Login to your IntelliRent account</p>

            <label>Mobile Number or Email</label>
            <input
              type="text"
              placeholder="Enter mobile number or email"
              value={loginIdentifier}
              onChange={(e) => setLoginIdentifier(e.target.value)}
              required
            />

            <label>Password</label>
            <input
              type="password"
              placeholder="Enter your password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              required
            />

            {authMessage && (
              <p className="auth-error">{authMessage}</p>
            )}

            <button type="submit">Login</button>

            <p>
              Don't have an account?{" "}
              <span
                onClick={() => {
                  setAuthMessage("");
                  setCurrentPage("register");
                }}
              >
                Sign Up
              </span>
            </p>
          </form>
        </section>
      ) : currentPage === "register" ? (
        /* Registration page */
        <section className="auth-section">
          <form className="auth-form" onSubmit={handleRegister}>
            <h2>Create Account</h2>
            <p>Join the IntelliRent community</p>

            <label>Full Name</label>
            <input
              type="text"
              placeholder="Enter your name"
              value={registerName}
              onChange={(e) => setRegisterName(e.target.value)}
              required
            />

            <label>Mobile Number</label>
            <input
              type="tel"
              placeholder="Enter 10-digit mobile number"
              value={registerPhone}
              onChange={(e) =>
                setRegisterPhone(
                  e.target.value.replace(/\D/g, "").slice(0, 10)
                )
              }
              maxLength={10}
              required
            />

            <label>Email Address (Optional)</label>
            <input
              type="email"
              placeholder="Enter your email (optional)"
              value={registerEmail}
              onChange={(e) => setRegisterEmail(e.target.value)}
            />

            <label>Password</label>
            <input
              type="password"
              placeholder="Create a password"
              value={registerPassword}
              onChange={(e) => setRegisterPassword(e.target.value)}
              required
              minLength={9}
              pattern="(?=.*[A-Za-z])(?=.*[0-9]).{9,}"
              title="Password must be more than 8 characters and contain at least one alphabet and one number"
            />

            <label>Register As</label>
            <select
              value={registerRole}
              onChange={(e) => setRegisterRole(e.target.value)}
            >
              <option value="customer">Customer</option>
              <option value="owner">Car Owner</option>
            </select>

            {authMessage && (
              <p className="auth-error">{authMessage}</p>
            )}

            <button type="submit">Create Account</button>

            <p>
              Already have an account?{" "}
              <span
                onClick={() => {
                  setAuthMessage("");
                  setCurrentPage("login");
                }}
              >
                Login
              </span>
            </p>
          </form>
        </section>

      ) : currentPage === "addCar" ? (
        /* Add New Car Page */
        <section className="auth-section">
          <form className="auth-form" onSubmit={handleAddCar}>
            <h2>{editingCarId ? "Edit Car Details" : "List Your Car"}</h2>
            <p>Enter your vehicle details to make it available for booking.</p>

            <label>Car Name *</label>
            <input
              value={carName}
              onChange={(e) => {
                const value = e.target.value;
                setCarName(value);
                const detectedDetails = getCarDetailsFromName(value);
                if (detectedDetails) {
                  setCarBrand(detectedDetails.brand);
                  setCarType(detectedDetails.type);
                  setNewCarPriceSuggestion(null);
                  setNewCarPriceError("");
                }
              }}
              placeholder="Example: Hyundai i10, Maruti Swift, Tata Nexon"
              required
            />

            <label>Brand</label>
            <input
              value={carBrand}
              onChange={(e) => {
                setCarBrand(e.target.value);
                setNewCarPriceSuggestion(null);
              }}
              placeholder="Example: Maruti"
            />

            <label>Model (Optional)</label>
            <input
              value={carModel}
              onChange={(e) => {
                setCarModel(e.target.value);
                setNewCarPriceSuggestion(null);
              }}
              placeholder="Optional: VXI, ZXI, Sportz, etc."
            />

            <label>Car Type</label>
            <select
              value={carType}
              onChange={(e) => {
                setCarType(e.target.value);
                setNewCarPriceSuggestion(null);
              }}
            >
              <option value="">Select car type</option>
              <option value="Hatchback">Hatchback</option>
              <option value="Sedan">Sedan</option>
              <option value="SUV">SUV</option>
              <option value="MUV">MUV</option>
            </select>

            <label>Registration Number *</label>
            <input
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value.toUpperCase())}
              placeholder="Example: TN45AB1234"
              required
            />

            <label>Fuel Type</label>
            <select value={fuelType} onChange={(e) => { setFuelType(e.target.value); setNewCarPriceSuggestion(null); }}>
              <option value="">Select fuel type</option>
              <option value="Petrol">Petrol</option>
              <option value="Diesel">Diesel</option>
              <option value="Electric">Electric</option>
              <option value="CNG">CNG</option>
              <option value="Hybrid">Hybrid</option>
            </select>

            <label>Transmission</label>
            <select
              value={transmission}
              onChange={(e) => { setTransmission(e.target.value); setNewCarPriceSuggestion(null); }}
            >
              <option value="">Select transmission</option>
              <option value="Manual">Manual</option>
              <option value="Automatic">Automatic</option>
            </select>

            <label>Seating Capacity</label>
            <input
              type="number"
              min="1"
              max="20"
              value={seatingCapacity}
              onChange={(e) => { setSeatingCapacity(e.target.value); setNewCarPriceSuggestion(null); }}
              placeholder="Example: 5"
            />

            <label>Car Location</label>
            <LocationInput
              style={{ marginBottom: 0 }}
              wrapperStyle={{ marginBottom: "20px" }}
              value={carLocation}
              onChange={(v) => {
                setCarLocation(v);
                setNewCarPriceSuggestion(null);
              }}
              placeholder="Enter city"
            />

            {!editingCarId && (
              <div
                style={{
                  marginTop: "8px",
                  padding: "14px",
                  border: "1px solid #dbe5ef",
                  borderRadius: "10px",
                  background: "#f7fafc",
                }}
              >
                <strong>Smart Rental Price Suggestion</strong>
                <p style={{ color: "#64748b", fontSize: "13px", margin: "6px 0 12px" }}>
                  Get a suggested daily rent using similar cars, district rental prices and historical booking demand.
                </p>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={handleGetNewCarPriceSuggestion}
                  disabled={newCarPriceLoading}
                >
                  {newCarPriceLoading ? "Calculating..." : "Get Suggested Price"}
                </button>
                {newCarPriceError && (
                  <p style={{ color: "#b91c1c", fontSize: "13px", margin: "9px 0 0" }}>
                    {newCarPriceError}
                  </p>
                )}
                {newCarPriceSuggestion && (
                  <div style={{ marginTop: "12px" }}>
                    <p style={{ margin: "5px 0", color: "#166534" }}>
                      Suggested Price: <strong>₹{Number(newCarPriceSuggestion.suggested_price).toLocaleString("en-IN")} / day</strong>
                    </p>
                    <p style={{ margin: "5px 0", fontSize: "13px", color: "#475569" }}>
                      Demand Level: {newCarPriceSuggestion.demand_level} · District bookings: {newCarPriceSuggestion.district_booking_count}
                    </p>
                    <p style={{ margin: "5px 0", fontSize: "12px", color: "#64748b" }}>
                      {newCarPriceSuggestion.pricing_method === "ML Price Prediction"
                        ? `Predicted by a Random Forest model trained on ${newCarPriceSuggestion.comparable_cars} listed car(s), adjusted for district demand.`
                        : `Based on ${newCarPriceSuggestion.comparable_cars} comparable car(s): ${newCarPriceSuggestion.price_basis}.`}
                    </p>
                    <button type="button" onClick={useNewCarSuggestedPrice} style={{ marginTop: "7px" }}>
                      Use Suggested Price
                    </button>
                  </div>
                )}
              </div>
            )}

            <label>Rent Per Day (₹) *</label>
            <input
              type="number"
              min="1"
              value={carRent}
              onChange={(e) => setCarRent(e.target.value)}
              placeholder="Enter your preferred daily rent or use the suggestion"
              required
            />
            {!editingCarId && (
              <p style={{ fontSize: "12px", color: "#64748b", marginTop: "-8px" }}>
                You have final control over the rental price. You can use the suggestion or enter your own amount.
              </p>
            )}

            {editingCarId && (
              <>
                <label>Availability</label>
                <select
                  value={carAvailability}
                  onChange={(e) => setCarAvailability(e.target.value)}
                >
                  <option value="available">Available for rent</option>
                  <option value="unavailable">Unavailable (customers cannot book)</option>
                </select>
              </>
            )}

            {carMessage && (
              <p style={{ color: carMessage.includes("successfully") ? "green" : "red" }}>
                {carMessage}
              </p>
            )}

            <button type="submit" disabled={carSubmitting}>
              {carSubmitting
  ? (editingCarId ? "Saving Changes..." : "Adding Car...")
  : (editingCarId ? "Save Changes" : "Add Car")}
            </button>

            <button
              type="button"
              className="secondary-btn"
              onClick={() => setCurrentPage("ownerCars")}
              style={{ marginTop: "10px" }}
            >
              ← Back to Home
            </button>
          </form>
        </section>


        ) : currentPage === "ownerProfile" ? (
        /* Owner Profile Page */
        <section
          className="auth-section"
          style={{ paddingTop: "50px", minHeight: "70vh" }}
        >
          <div className="auth-form">
            <h2>My Profile</h2>
            <p>View and manage your owner account details.</p>

            {profileLoading ? (
              <p>Loading profile...</p>
            ) : profileError && !ownerProfile ? (
              <p className="auth-error">{profileError}</p>
            ) : ownerProfile ? (
              <form onSubmit={handleProfileUpdate}>
                <label>Full Name</label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  disabled={!profileEditing}
                  required
                />

                <label>Email Address</label>
                <input
                  type="email"
                  value={profileEmail}
                  onChange={(e) => setProfileEmail(e.target.value)}
                  disabled={!profileEditing}
                  placeholder="Enter email address"
                />

                <label>Mobile Number</label>
                <input
                  type="tel"
                  value={profilePhone}
                  onChange={(e) =>
                    setProfilePhone(
                      e.target.value.replace(/\D/g, "").slice(0, 10)
                    )
                  }
                  maxLength={10}
                  disabled={!profileEditing}
                  required
                />

                <label>Account Type</label>
                <input
                  type="text"
                  value="Car Owner"
                  disabled
                />

                {profileMessage && (
                  <p style={{ color: "green", marginTop: "12px" }}>
                    {profileMessage}
                  </p>
                )}

                {profileError && (
                  <p className="auth-error">{profileError}</p>
                )}

                {!profileEditing ? (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMessage("");
                      setProfileError("");
                      setProfileEditing(true);
                    }}
                  >
                    Edit Profile
                  </button>
                ) : (
                  <>
                    <button type="submit" disabled={profileSaving}>
                      {profileSaving ? "Saving..." : "Save Changes"}
                    </button>

                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => {
                        setProfileName(ownerProfile.name || "");
                        setProfileEmail(ownerProfile.email || "");
                        setProfilePhone(ownerProfile.phone || "");
                        setProfileEditing(false);
                        setProfileError("");
                        setProfileMessage("");
                      }}
                    >
                      Cancel
                    </button>
                  </>
                )}
              </form>
            ) : null}

            <button
              type="button"
              className="secondary-btn"
              onClick={() => setCurrentPage("ownerCars")}
              style={{ marginTop: "15px" }}
            >
              ← Back to Home
            </button>
          </div>
        </section>

      ) : currentPage === "ownerCars" ? (
        /* Owner's Listed Cars Page */
        <section className="featured-section" style={{ paddingTop: "50px", minHeight: "70vh" }}>
          <h2>My Listed Cars</h2>
          <p className="section-subtitle">
            View all vehicles registered under your account.
          </p>
{carMessage && (
  <p style={{ color: "green", marginTop: "15px" }}>
    {carMessage}
  </p>
)}
          <button onClick={loadOwnerCars} disabled={ownerCarsLoading}>
            {ownerCarsLoading ? "Refreshing..." : "Refresh My Cars"}
          </button>

          <button
            className="secondary-btn"
            onClick={openAddCar}
            style={{ marginLeft: "10px" }}
          >
            + List Another Car
          </button>

          {ownerCarsError && (
            <p style={{ color: "red", marginTop: "15px" }}>{ownerCarsError}</p>
          )}

          {ownerCarsLoading ? (
            <p>Loading your cars...</p>
          ) : ownerCars.length === 0 ? (
            <p style={{ marginTop: "25px" }}>You haven't listed any cars yet.</p>
          ) : (
            <div className="car-grid" style={{ marginTop: "25px" }}>
              {ownerCars.map((car) => (
                <div className="car-card" key={car.car_id}>
                  <div className="car-placeholder">🚗</div>

                  <div className="car-details">
                    <h3>{car.car_name}</h3>
                    <p>{car.brand || "Brand not specified"} · {car.model || ""}</p>
                    <p>{car.car_type || "Type not specified"}</p>
                    <p>Registration: {car.registration_number}</p>
                    <p>Fuel: {car.fuel_type || "Not specified"}</p>
                    <p>Transmission: {car.transmission || "Not specified"}</p>
                    <p>Seats: {car.seating_capacity || "Not specified"}</p>
                    <p>Location: {car.location || "Not specified"}</p>

                    <div className="car-bottom">
                      <strong>
                        ₹{Number(car.rent_per_day).toLocaleString("en-IN")} / day
                      </strong>
                      <span>{car.availability_status}</span>
                    </div>

                    {(() => {
                      const pricing = ownerSuggestedPrices[car.car_id];
                      return (
                        <div
                          style={{
                            marginTop: "14px",
                            padding: "12px",
                            border: "1px solid #dbe5ef",
                            borderRadius: "9px",
                            background: "#f7fafc",
                          }}
                        >
                          <strong style={{ display: "block", marginBottom: "8px" }}>
                            AI Dynamic Pricing
                          </strong>
                          {pricing ? (
                            <>
                              <p style={{ margin: "5px 0" }}>
                                Demand Level: <strong>{pricing.demand_level || "Not available"}</strong>
                              </p>
                              <p style={{ margin: "5px 0" }}>
                                Booking Count: {pricing.booking_count ?? "Not available"}
                              </p>
                              <p style={{ margin: "5px 0" }}>
                                Season: {pricing.season || "Not available"}
                              </p>
                              {pricing.suggested_price !== null && pricing.suggested_price !== undefined ? (
                                <>
                                <p style={{ margin: "8px 0 0", color: "#176b45" }}>
                                  Suggested Price: <strong>₹{Number(pricing.suggested_price).toLocaleString("en-IN")} / day</strong>
                                </p>
                                {Math.round(Number(pricing.suggested_price)) !== Math.round(Number(car.rent_per_day)) && (
                                  <button
                                    type="button"
                                    style={{ marginTop: "10px" }}
                                    onClick={() => handleApplySuggestedPrice(car, pricing.suggested_price)}
                                  >
                                    Apply suggested price
                                  </button>
                                )}
                              </>
                              ) : (
                                <p style={{ margin: "8px 0 0", color: "#6b7280" }}>
                                  {pricing.message || "Demand information not available"}
                                </p>
                              )}
                            </>
                          ) : (
                            <p style={{ margin: 0, color: "#6b7280" }}>
                              {suggestedPricesError || "Suggested price is not available."}
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    <div style={{ display: "flex", gap: "10px", marginTop: "15px" }}>
  <button onClick={() => openEditCar(car)}>
    Edit
  </button>

  <button
    className="secondary-btn"
    onClick={() => handleDeleteCar(car.car_id)}
  >
    Delete
  </button>
</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          
        </section>

      ) : currentPage === "ownerBookings" ? (
        /* Owner booking requests page */
        <section
          className="featured-section"
          style={{ paddingTop: "50px", minHeight: "70vh" }}
        >
          <h2>My Booking Requests</h2>

          <p className="section-subtitle">
            View and manage booking requests for your cars.
          </p>

          <button
            onClick={loadOwnerBookings}
            disabled={ownerBookingsLoading}
          >
            {ownerBookingsLoading ? "Refreshing..." : "Refresh Requests"}
          </button>

          {ownerBookingsMessage && (
            <p style={{ color: "green", marginTop: "15px" }}>
              {ownerBookingsMessage}
            </p>
          )}

          {ownerBookingsError && (
            <p style={{ color: "red", marginTop: "15px" }}>
              {ownerBookingsError}
            </p>
          )}
          {paymentMessage && <p style={{ color: "green", marginTop: "12px" }}>{paymentMessage}</p>}
          {paymentError && <p style={{ color: "red", marginTop: "12px" }}>{paymentError}</p>}

          {ownerBookingsLoading ? (
            <p>Loading booking requests...</p>
          ) : ownerBookings.length === 0 ? (
            <div style={{ marginTop: "28px", padding: "28px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "14px", maxWidth: "680px" }}>
              <h3 style={{ marginTop: 0 }}>No booking requests yet</h3>
              <p style={{ color: "#64748b", lineHeight: 1.6 }}>
                Your cars are listed and ready for customers. New booking requests will appear here. You can manage your car listings anytime.
              </p>
              <button className="secondary-btn" onClick={openOwnerCars}>
                Manage My Cars
              </button>
            </div>
          ) : (
            <div className="booking-grid">
              {ownerBookings.map((booking) => {
                const status = String(
                  booking.booking_status || "pending"
                ).toLowerCase();

                const statusClass =
                  status === "confirmed"
                    ? "confirmed"
                    : status === "rejected"
                    ? "rejected"
                    : status === "cancelled"
                    ? "cancelled"
                    : status === "completed"
                    ? "completed"
                    : "pending";

                return (
                  <article
                    className="customer-booking-card"
                    key={booking.booking_id}
                  >
                    <div className="booking-card-heading">
                      <div>
                        <p className="booking-number">
                          BOOKING #{booking.booking_id}
                        </p>
                        <h3>{booking.car_name || "Car booking"}</h3>
                        <p className="booking-car-subtitle">
                          {booking.brand || ""}
                          {booking.brand ? " · " : ""}
                          {booking.car_location || booking.location || ""}
                        </p>
                      </div>

                      <span className={`booking-status ${statusClass}`}>
                        {status}
                      </span>
                    </div>

                    <div className="booking-info-section">
                      <h4>Customer details</h4>
                      <div className="booking-info-row">
                        <span>Customer name</span>
                        <strong>
                          {booking.customer_name || "Customer"}
                        </strong>
                      </div>
                      <div className="booking-info-row">
                        <span>Mobile number</span>
                        {booking.customer_phone ? (
                          <a href={`tel:${booking.customer_phone}`}>
                            {booking.customer_phone}
                          </a>
                        ) : (
                          <strong>Not available</strong>
                        )}
                      </div>
                    </div>

                    <div className="booking-info-section">
                      <h4>Car details</h4>
                      <div className="booking-info-row">
                        <span>Registration number</span>
                        <strong>
                          {booking.registration_number || "Not provided"}
                        </strong>
                      </div>
                    </div>

                    <div className="booking-info-section">
                      <h4>Trip details</h4>
                      <div className="booking-info-row">
                        <span>Pickup location</span>
                        <strong>
                          {booking.pickup_location || "Not provided"}
                        </strong>
                      </div>
                      <div className="booking-info-row">
                        <span>Pickup date</span>
                        <strong>
                          {String(booking.pickup_date || "").slice(0, 10) || "—"}
                        </strong>
                      </div>
                      <div className="booking-info-row">
                        <span>Return date</span>
                        <strong>
                          {String(booking.return_date || "").slice(0, 10) || "—"}
                        </strong>
                      </div>
                      <div className="booking-info-row">
                        <span>Duration</span>
                        <strong>{booking.total_days || 0} day(s)</strong>
                      </div>
                    </div>

                    <div className="booking-total-row">
                      <span>Total rental amount</span>
                      <strong>
                        ₹{Number(booking.rent_amount || 0).toLocaleString("en-IN")}
                      </strong>
                    </div>

                    {status === "pending" && (
                      <div style={{ display: "flex", gap: "10px", marginTop: "18px", flexWrap: "wrap" }}>
                        <button
                          className="confirm-btn"
                          onClick={() =>
                            handleBookingStatus(booking.booking_id, "confirm")
                          }
                          disabled={updatingBookingId === booking.booking_id}
                        >
                          {updatingBookingId === booking.booking_id
                            ? "Please wait..."
                            : "Confirm"}
                        </button>

                        <button
                          className="reject-btn"
                          onClick={() =>
                            handleBookingStatus(booking.booking_id, "reject")
                          }
                          disabled={updatingBookingId === booking.booking_id}
                        >
                          Reject
                        </button>
                      </div>
                    )}

                    {status === "confirmed" || status === "completed" ? (
                      <div className="booking-info-section" style={{ marginTop: "18px" }}>
                        <h4>Payment Details</h4>
                        <div className="booking-info-row">
                          <span>Payment status</span>
                          <strong style={{ color: String(booking.payment_status || "Pending").toLowerCase() === "paid" ? "#15803d" : "#b45309" }}>
                            {booking.payment_status || "Pending"}
                          </strong>
                        </div>
                        <div className="booking-info-row">
                          <span>Payment method (chosen by customer)</span>
                          <strong>{booking.payment_method || "Cash"}</strong>
                        </div>
                        {String(booking.payment_status || "Pending").toLowerCase() === "paid" ? (
                          <button
                            type="button"
                            className="confirm-btn"
                            style={{ marginTop: "12px" }}
                            onClick={() => setSelectedInvoice(booking)}
                          >
                            View Invoice / Receipt
                          </button>
                        ) : (
                          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center", marginTop: "12px" }}>
                            <button
                              className="confirm-btn"
                              onClick={() => handlePaymentUpdate(booking)}
                              disabled={updatingPaymentId === booking.booking_id}
                            >
                              {updatingPaymentId === booking.booking_id ? "Updating..." : "Mark as Paid"}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : currentPage === "customerBookings" ? (
        /* Customer booking history page */
        <section className="featured-section customer-bookings-section">
          <h2>My Bookings</h2>
          <p className="section-subtitle">
            Your car, owner and trip details are shown below.
          </p>

          <button
            className="refresh-bookings-btn"
            onClick={loadCustomerBookings}
            disabled={customerBookingsLoading}
          >
            {customerBookingsLoading ? "Refreshing..." : "Refresh Bookings"}
          </button>

          {customerBookingsError && (
            <p className="booking-page-error">{customerBookingsError}</p>
          )}
          {reviewMessage && reviewBookingId === null && (
            <p className="booking-success-message">{reviewMessage}</p>
          )}

          {customerBookingsLoading ? (
            <p className="booking-empty-message">Loading your bookings...</p>
          ) : customerBookings.length === 0 ? (
            <p className="booking-empty-message">
              You haven't made any bookings yet.
            </p>
          ) : (
            <div className="booking-grid">
              {customerBookings.map((booking) => {
                const status = String(booking.booking_status || "pending").toLowerCase();
                const statusClass =
                  status === "confirmed"
                    ? "confirmed"
                    : status === "rejected"
                    ? "rejected"
                    : status === "cancelled"
                    ? "cancelled"
                    : status === "completed"
                    ? "completed"
                    : "pending";

                return (
                  <article className="customer-booking-card" key={booking.booking_id}>
                    <div className="booking-card-heading">
                      <div>
                        <p className="booking-number">BOOKING #{booking.booking_id}</p>
                        <h3>{booking.car_name || "Car booking"}</h3>
                        <p className="booking-car-subtitle">
                          {booking.brand || ""}
                          {booking.brand ? " · " : ""}
                          {booking.car_location || ""}
                        </p>
                      </div>
                      <span className={`booking-status ${statusClass}`}>
                        {status}
                      </span>
                    </div>

                    <div className="booking-info-section">
                      <h4>Car details</h4>
                      <div className="booking-info-row">
                        <span>Registration number</span>
                        <strong>{booking.registration_number || "Not provided"}</strong>
                      </div>
                    </div>

                    <div className="booking-info-section">
                      <h4>Owner contact</h4>
                      {status === "confirmed" ? (
                        <>
                          <div className="booking-info-row">
                            <span>Owner name</span>
                            <strong>{booking.owner_name || "Not available"}</strong>
                          </div>
                          <div className="booking-info-row">
                            <span>Mobile number</span>
                            {booking.owner_phone ? (
                              <a href={`tel:${booking.owner_phone}`}>
                                {booking.owner_phone}
                              </a>
                            ) : (
                              <strong>Not available</strong>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="owner-contact-note">
                          Owner contact details will be available after the
                          booking is confirmed.
                        </p>
                      )}
                    </div>

                    <div className="booking-info-section">
                        <h4>Trip details</h4>
                        <div className="booking-info-row">
                          <span>Pickup location</span>
                          <strong>{booking.pickup_location || "Not provided"}</strong>
                        </div>
                        <div className="booking-info-row">
                          <span>Pickup date</span>
                          <strong>{String(booking.pickup_date || "").slice(0, 10) || "—"}</strong>
                        </div>
                        <div className="booking-info-row">
                          <span>Return date</span>
                          <strong>{String(booking.return_date || "").slice(0, 10) || "—"}</strong>
                        </div>
                        <div className="booking-info-row">
                          <span>Duration</span>
                          <strong>{booking.total_days || 0} day(s)</strong>
                        </div>
                      </div>

                      <div className="booking-total-row">
                        <span>Total rental amount</span>
                        <strong>
                          ₹{Number(booking.rent_amount || 0).toLocaleString("en-IN")}
                        </strong>
                      </div>

                      <div className="booking-info-section" style={{ marginTop: "16px" }}>
                        <h4>Payment Details</h4>
                        <div className="booking-info-row">
                          <span>Payment status</span>
                          <strong style={{ color: String(booking.payment_status || "Pending").toLowerCase() === "paid" ? "#15803d" : "#b45309" }}>
                            {booking.payment_status || "Pending"}
                          </strong>
                        </div>
                        {String(booking.payment_status || "Pending").toLowerCase() === "paid" ? (
                          <>
                            <div className="booking-info-row">
                              <span>Payment method</span>
                              <strong>{booking.payment_method || "—"}</strong>
                            </div>
                            <button
                              type="button"
                              className="confirm-btn"
                              style={{ marginTop: "12px" }}
                              onClick={() => setSelectedInvoice(booking)}
                            >
                              View Invoice / Receipt
                            </button>
                          </>
                        ) : (
                          <>
                            <div className="booking-info-row">
                              <span>Payment method</span>
                              <strong>{booking.payment_method || "Cash"}</strong>
                            </div>
                            <p className="owner-contact-note">Pay the owner using this method. Once the owner marks the payment as Paid, your invoice will appear here.</p>
                          </>
                        )}
                      </div>

                      {status === "completed" && (
                        <div className="booking-info-section review-section">
                          <h4>Customer Review</h4>
                          {booking.review_id ? (
                            <div className="review-submitted">
                              <p style={{ color: "#d69e00", fontSize: "22px", margin: "4px 0" }}>
                                {"★".repeat(Number(booking.review_rating || 0))}
                                {"☆".repeat(5 - Number(booking.review_rating || 0))}
                              </p>
                              <strong>Reviewed</strong>
                              {booking.review_comments && (
                                <p>{booking.review_comments}</p>
                              )}
                            </div>
                          ) : reviewBookingId === booking.booking_id ? (
                            <div className="review-form">
                              <label htmlFor={`review-rating-${booking.booking_id}`}>Your rating</label>
                              <select
                                id={`review-rating-${booking.booking_id}`}
                                value={reviewRating}
                                onChange={(e) => setReviewRating(Number(e.target.value))}
                              >
                                <option value={5}>5 - Excellent</option>
                                <option value={4}>4 - Very Good</option>
                                <option value={3}>3 - Good</option>
                                <option value={2}>2 - Fair</option>
                                <option value={1}>1 - Poor</option>
                              </select>
                              <label htmlFor={`review-comments-${booking.booking_id}`}>Comments (optional)</label>
                              <textarea
                                id={`review-comments-${booking.booking_id}`}
                                value={reviewComments}
                                onChange={(e) => setReviewComments(e.target.value)}
                                placeholder="Share your experience with this car..."
                                rows={3}
                              />
                              <div style={{ display: "flex", gap: "10px", marginTop: "10px" }}>
                                <button
                                  type="button"
                                  className="confirm-btn"
                                  disabled={reviewSubmitting}
                                  onClick={() => handleReviewSubmit(booking.booking_id)}
                                >
                                  {reviewSubmitting ? "Submitting..." : "Submit Review"}
                                </button>
                                <button
                                  type="button"
                                  className="reject-btn"
                                  disabled={reviewSubmitting}
                                  onClick={() => {
                                    setReviewBookingId(null);
                                    setReviewComments("");
                                    setReviewRating(5);
                                    setReviewMessage("");
                                  }}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="confirm-btn"
                              onClick={() => {
                                setReviewBookingId(booking.booking_id);
                                setReviewRating(5);
                                setReviewComments("");
                                setReviewMessage("");
                              }}
                            >
                              Write a Review
                            </button>
                          )}
                          {reviewMessage && reviewBookingId === booking.booking_id && (
                            <p className="booking-page-error">{reviewMessage}</p>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            <button
              className="back-home-btn"
              onClick={() => setCurrentPage("home")}
            >
              ← Back to Home
            </button>
          </section>
        ) : (
          /* Customer booking form */
          <section className="auth-section">
            <form className="auth-form" onSubmit={handleBookingSubmit}>
              <h2>Book Your Car</h2>
              <p>Enter your trip details to request a booking.</p>

              {selectedCar && (
                <div
                  style={{
                    background: "#eff6ff",
                    padding: "15px",
                    borderRadius: "10px",
                    marginBottom: "20px",
                  }}
                >
                  <h3>{selectedCar.car_name}</h3>
                  <p>{selectedCar.brand} · {selectedCar.car_type}</p>
                  <p>{selectedCar.location} · {selectedCar.fuel_type}</p>
                  <strong>₹{selectedCar.rent_per_day} / day</strong>
                </div>
              )}

              <label>Pickup Location</label>
              <input
                type="text"
                placeholder="Enter pickup location"
                value={bookingPickupLocation}
                onChange={(e) => setBookingPickupLocation(e.target.value)}
                required
            />

            <label>Pickup Date</label>
            <input
              type="date"
              min={today}
              value={bookingPickupDate}
              onChange={(e) => {
                setBookingPickupDate(e.target.value);

                if (
                  bookingReturnDate &&
                  bookingReturnDate <= e.target.value
                ) {
                  setBookingReturnDate("");
                }
              }}
              required
            />

            <label>Return Date</label>
            <input
              type="date"
              min={bookingPickupDate || today}
              value={bookingReturnDate}
              onChange={(e) => setBookingReturnDate(e.target.value)}
              required
            />

            <label>Payment Method</label>
            <select
              value={bookingPaymentMethod}
              onChange={(e) => setBookingPaymentMethod(e.target.value)}
              required
            >
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Bank Transfer">Bank Transfer</option>
            </select>

            <div
              style={{
                background: "#f8fafc",
                padding: "15px",
                borderRadius: "10px",
                marginBottom: "18px",
              }}
            >
              <p>
                Rental duration: <strong>{bookingDays} day(s)</strong>
              </p>
              <p>
                Total amount:{" "}
                <strong style={{ color: "#2563eb" }}>
                  ₹{bookingTotal.toLocaleString("en-IN")}
                </strong>
              </p>
              <p>
                Payment method: <strong>{bookingPaymentMethod}</strong>
              </p>
              <small>
                Final booking is subject to owner confirmation. You pay the owner directly using the selected method.
              </small>
            </div>

            {bookingMessage && (
              <p className="auth-error">{bookingMessage}</p>
            )}

            <button type="submit" disabled={bookingSubmitting}>
              {bookingSubmitting
                ? "Submitting..."
                : "Submit Booking Request"}
            </button>

            <p>
              <span
                onClick={() => {
                  setSelectedCar(null);
                  setBookingMessage("");
                  setCurrentPage("home");
                }}
              >
                ← Back to cars
              </span>
            </p>
          </form>
        </section>
      )}
        </main>
      </div>
      {selectedInvoice && (
        <div className="invoice-overlay" role="dialog" aria-modal="true" aria-label="Booking invoice and receipt">
          <div className="invoice-panel" id="intellirent-invoice">
            <div className="invoice-header">
              <div>
                <h2>IntelliRent</h2>
                <p>Booking Invoice & Payment Receipt</p>
              </div>
              <strong>#{selectedInvoice.booking_id}</strong>
            </div>
            <hr />
            <h3>Rental Details</h3>
            <div className="invoice-row"><span>Car</span><strong>{selectedInvoice.car_name || "—"}</strong></div>
            <div className="invoice-row"><span>Registration number</span><strong>{selectedInvoice.registration_number || "—"}</strong></div>
            <div className="invoice-row"><span>Customer</span><strong>{selectedInvoice.customer_name || (loggedInUser?.role === "customer" ? loggedInUser.name : "—")}</strong></div>
            <div className="invoice-row"><span>Owner</span><strong>{selectedInvoice.owner_name || (loggedInUser?.role === "owner" ? loggedInUser.name : "—")}</strong></div>
            <div className="invoice-row"><span>Pickup location</span><strong>{selectedInvoice.pickup_location || "—"}</strong></div>
            <div className="invoice-row"><span>Pickup date</span><strong>{String(selectedInvoice.pickup_date || "").slice(0, 10) || "—"}</strong></div>
            <div className="invoice-row"><span>Return date</span><strong>{String(selectedInvoice.return_date || "").slice(0, 10) || "—"}</strong></div>
            <div className="invoice-row"><span>Duration</span><strong>{selectedInvoice.total_days || 0} day(s)</strong></div>
            {Number(selectedInvoice.total_days) > 0 && (
              <div className="invoice-row"><span>Rent per day</span><strong>₹{Math.round(Number(selectedInvoice.rent_amount || 0) / Number(selectedInvoice.total_days)).toLocaleString("en-IN")}</strong></div>
            )}
            <hr />
            <div className="invoice-row invoice-total"><span>Total amount paid</span><strong>₹{Number(selectedInvoice.rent_amount || 0).toLocaleString("en-IN")}</strong></div>
            <div className="invoice-row"><span>Payment method</span><strong>{selectedInvoice.payment_method || "—"}</strong></div>
            <div className="invoice-row"><span>Payment status</span><strong style={{ color: "#15803d" }}>PAID</strong></div>
            {selectedInvoice.paid_at && <div className="invoice-row"><span>Paid on</span><strong>{String(selectedInvoice.paid_at).slice(0, 19).replace("T", " ")}</strong></div>}
            <p className="invoice-thanks">Thank you for choosing IntelliRent.</p>
            <div className="invoice-actions no-print">
              <button className="confirm-btn" onClick={() => window.print()}>Print / Save as PDF</button>
              <button className="reject-btn" onClick={() => setSelectedInvoice(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
      <style>{`
        /* IntelliRent top header and role-based sidebar layout */
        .navbar { display:flex !important; align-items:center !important; justify-content:space-between !important; gap:20px !important; min-height:78px; padding:14px clamp(20px, 4vw, 56px) !important; box-sizing:border-box; background:#fff; position:relative; z-index:30; }
        .navbar > h2 { margin:0 !important; cursor:pointer; white-space:nowrap; }
        .header-actions { display:flex; align-items:center; justify-content:flex-end; gap:12px; }
        .header-actions > button { min-height:42px; padding:9px 18px; white-space:nowrap; }
        .welcome-user { color:#1e293b; font-weight:600; white-space:nowrap; }
        .header-logout { border-radius:8px; }
        .mobile-menu-toggle { display:none; font-size:22px; line-height:1; }
        .app-shell { display:flex; align-items:stretch; min-height:calc(100vh - 78px); position:relative; }
        .app-sidebar { width:250px; flex:0 0 250px; background:#f1f5fb; border-right:1px solid #e2e8f0; padding:24px 14px; box-sizing:border-box; display:flex; flex-direction:column; gap:7px; }
        .sidebar-heading { padding:4px 12px 14px; color:#64748b; font-size:11px; font-weight:800; letter-spacing:1.2px; }
        .app-sidebar > button { display:flex; align-items:center; gap:12px; width:100%; min-height:46px; padding:11px 13px; border:0; border-radius:9px; background:transparent; color:#334155; text-align:left; font-size:14px; font-weight:600; cursor:pointer; transition:background .18s ease,color .18s ease; }
        .app-sidebar > button:hover { background:#e2eaf7; color:#1d4ed8; }
        .app-sidebar > button.active { background:#dbeafe; color:#1d4ed8; }
        .app-sidebar > button > span { flex:1; }
        .notif-badge { font-style:normal; min-width:20px; height:20px; padding:0 6px; border-radius:10px; background:#ef4444; color:#fff; font-size:12px; font-weight:700; display:inline-flex; align-items:center; justify-content:center; }
        .sidebar-divider { height:1px; background:#dbe3ef; margin:10px 8px; }
        .app-main-content { flex:1 1 auto; min-width:0; width:calc(100% - 250px); }
        .public-shell .app-main-content { width:100%; }
        .sidebar-backdrop { display:none; }
        @media (max-width: 760px) {
          .navbar { min-height:68px; padding:12px 16px !important; }
          .welcome-user { font-size:13px; }
          .header-actions { gap:7px; }
          .header-actions > button { min-height:38px; padding:8px 11px; font-size:13px; }
          .mobile-menu-toggle { display:inline-flex !important; align-items:center; justify-content:center; width:40px; padding:6px !important; }
          .app-sidebar { position:fixed; z-index:60; top:68px; bottom:0; left:0; width:270px; max-width:82vw; transform:translateX(-105%); transition:transform .22s ease; box-shadow:8px 0 28px rgba(15,23,42,.12); overflow-y:auto; }
          .sidebar-open .app-sidebar { transform:translateX(0); }
          .sidebar-backdrop { display:block; position:fixed; z-index:55; inset:68px 0 0; border:0; background:rgba(15,23,42,.35); opacity:0; pointer-events:none; }
          .sidebar-open .sidebar-backdrop { opacity:1; pointer-events:auto; }
          .app-main-content { width:100%; }
        }
        @media (min-width: 761px) { .app-sidebar { position:sticky; top:0; height:calc(100vh - 78px); overflow-y:auto; } }
        .invoice-overlay { position: fixed; inset: 0; z-index: 9999; background: rgba(15,23,42,.62); display:flex; align-items:center; justify-content:center; padding:20px; overflow:auto; }
        .invoice-panel { background:#fff; color:#1e293b; width:min(620px,100%); max-height:90vh; overflow:auto; padding:30px; border-radius:14px; box-shadow:0 20px 60px rgba(0,0,0,.25); }
        .invoice-header { display:flex; justify-content:space-between; align-items:center; gap:15px; }
        .invoice-header h2 { margin:0; color:#1d4ed8; }
        .invoice-header p { margin:5px 0; color:#64748b; }
        .invoice-panel h3 { margin:22px 0 12px; }
        .invoice-row { display:flex; justify-content:space-between; gap:18px; padding:9px 0; border-bottom:1px solid #e2e8f0; }
        .invoice-row span { color:#64748b; }
        .invoice-row strong { text-align:right; }
        .invoice-total { font-size:18px; font-weight:700; }
        .invoice-thanks { text-align:center; margin:24px 0 12px; color:#64748b; }
        .invoice-actions { display:flex; justify-content:center; gap:12px; margin-top:20px; }
        @page { margin: 12mm; }
        @media print {
          html, body { height:auto !important; overflow:visible !important; background:#fff !important; }
          .navbar, .app-shell { display:none !important; }
          .invoice-overlay { position:static !important; inset:auto; background:#fff; padding:0; display:block; overflow:visible; }
          .invoice-panel { width:100%; max-height:none; overflow:visible; box-shadow:none; border-radius:0; padding:0; page-break-inside:avoid; break-inside:avoid; }
          .no-print { display:none !important; }
        }
      `}</style>
    </div>
  );
}

export default App;
