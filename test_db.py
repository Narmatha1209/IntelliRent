
from db import get_db_connection

connection = get_db_connection()

if connection:
    print("IntelliRent Database Test: SUCCESS")
    connection.close()
else:
    print("IntelliRent Database Test: FAILED")
   