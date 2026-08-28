"""
Simulates a production application using the BugIntel SDK.
Run the backend first, create a project, then run this with that
project's API key to watch error groups + an auto-created issue
appear in the dashboard.

    python demo_app.py bik_xxxxxxxxxxxx
"""
import sys
import random
import time

sys.path.insert(0, ".")
from our_sdk import Client


def process_payment(fail: bool):
    if fail:
        raise ValueError("UPI payment gateway returned status 502")


def main():
    if len(sys.argv) < 2:
        print("Usage: python demo_app.py <api_key>")
        sys.exit(1)

    api_key = sys.argv[1]
    client = Client(api_key=api_key, base_url="http://localhost:8000", app_version="1.4.2")

    print("Simulating traffic... sending ~15 errors (same underlying bug)")
    for i in range(15):
        try:
            process_payment(fail=True)
        except Exception as e:
            client.capture_exception(
                e,
                endpoint="/api/checkout",
                user_hash=f"user_{random.randint(1, 8)}",
                extra={"cart_total": round(random.uniform(10, 200), 2)},
            )
        time.sleep(0.1)

    client.flush()
    print("Done. Check the dashboard's Error Explorer / Issues.")


if __name__ == "__main__":
    main()
