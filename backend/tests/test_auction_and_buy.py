import io
from fastapi.testclient import TestClient
from app.main import app


def _login(client: TestClient, username: str, role: str = "user") -> tuple[str, str]:
    resp = client.post("/api/auth/login", json={"username": username, "role": role})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    return data["access_token"], data["user"]["id"]


def _create_item(client: TestClient, token: str, title: str, category: str, base_price: float) -> dict:
    fake_png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    resp = client.post(
        "/api/items",
        headers={"Authorization": f"Bearer {token}"},
        data={
            "title": title,
            "description": f"Test {title} in good condition",
            "category": category,
            "base_price": str(base_price),
        },
        files={"image": ("test.png", io.BytesIO(fake_png), "image/png")},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_full_sell_bid_and_buy_flow():
    with TestClient(app) as client:
        seller_token, _ = _login(client, "test_seller_1")
        buyer1_token, buyer1_id = _login(client, "test_buyer_1")
        buyer2_token, buyer2_id = _login(client, "test_buyer_2")

        # 1. Seller creates two items
        fridge = _create_item(client, seller_token, "Test Fridge", "Electronics", 5000)
        chair = _create_item(client, seller_token, "Wooden Chair", "Furniture", 800)

        assert fridge["status"] == "auction"
        assert fridge["auction_ends_at"].endswith("Z") or "+00:00" in fridge["auction_ends_at"]

        # 2. Category & search filtering on auctions
        elec = client.get("/api/items/auctions?category=Electronics&q=Fridge")
        assert elec.status_code == 200
        assert any(i["id"] == fridge["id"] for i in elec.json())
        assert all(i["category"] == "Electronics" for i in elec.json())

        # 3. Seller cannot bid on own item
        self_bid = client.post(
            f"/api/items/{fridge['id']}/bid",
            headers={"Authorization": f"Bearer {seller_token}"},
            json={"amount": 5500},
        )
        assert self_bid.status_code == 400

        # 4. Bid below base price fails
        low_bid = client.post(
            f"/api/items/{fridge['id']}/bid",
            headers={"Authorization": f"Bearer {buyer1_token}"},
            json={"amount": 4000},
        )
        assert low_bid.status_code == 400

        # 5. Valid first bid by buyer1
        bid1 = client.post(
            f"/api/items/{fridge['id']}/bid",
            headers={"Authorization": f"Bearer {buyer1_token}"},
            json={"amount": 5200},
        )
        assert bid1.status_code == 200
        assert bid1.json()["current_highest_bid"] == 5200
        assert bid1.json()["highest_bidder_id"] == buyer1_id

        # 6. Higher bid by buyer2 outbids buyer1
        bid2 = client.post(
            f"/api/items/{fridge['id']}/bid",
            headers={"Authorization": f"Bearer {buyer2_token}"},
            json={"amount": 6000},
        )
        assert bid2.status_code == 200
        assert bid2.json()["current_highest_bid"] == 6000
        assert bid2.json()["highest_bidder_id"] == buyer2_id
        assert bid2.json()["bid_count"] == 2

        # 7. Seller stops bid early -> confirmed & sold to buyer2
        stop = client.post(
            f"/api/items/{fridge['id']}/stop-bid",
            headers={"Authorization": f"Bearer {seller_token}"},
            json={"zero_bid_action": "direct_sale"},
        )
        assert stop.status_code == 200
        assert stop.json()["status"] == "sold"
        assert stop.json()["highest_bidder_id"] == buyer2_id

        # 8. Unbid chair expires after 24h -> moves to direct_sale
        expired = client.post(
            f"/api/items/{chair['id']}/simulate-expiry",
            headers={"Authorization": f"Bearer {seller_token}"},
        )
        assert expired.status_code == 200
        assert expired.json()["status"] == "direct_sale"

        # 9. Normal sale listing includes chair under Furniture
        direct = client.get("/api/items/direct-sale?category=Furniture")
        assert direct.status_code == 200
        assert any(i["id"] == chair["id"] for i in direct.json())

        # 9b. Test negotiation offer & seller acceptance on another direct_sale item
        table = _create_item(client, seller_token, "Study Table", "Furniture", 1500)
        client.post(
            f"/api/items/{table['id']}/simulate-expiry",
            headers={"Authorization": f"Bearer {seller_token}"},
        )
        offer = client.post(
            f"/api/items/{table['id']}/negotiate",
            headers={"Authorization": f"Bearer {buyer2_token}"},
            json={"amount": 1200},
        )
        assert offer.status_code == 201, offer.text
        accepted = client.post(
            f"/api/items/offers/{offer.json()['id']}/respond",
            headers={"Authorization": f"Bearer {seller_token}"},
            json={"action": "accepted"},
        )
        assert accepted.status_code == 200
        assert accepted.json()["status"] == "accepted"

        # 10. buyer1 buys the chair from Normal Sale
        bought = client.post(
            f"/api/items/{chair['id']}/buy",
            headers={"Authorization": f"Bearer {buyer1_token}"},
        )
        assert bought.status_code == 200
        assert bought.json()["status"] == "sold"
        assert bought.json()["highest_bidder_id"] == buyer1_id
        assert bought.json()["current_highest_bid"] == 800

        # 11. my-bids includes both items buyer1 interacted with
        my_bids = client.get(
            "/api/items/my-bids",
            headers={"Authorization": f"Bearer {buyer1_token}"},
        )
        assert my_bids.status_code == 200
        ids = {i["id"] for i in my_bids.json()}
        assert fridge["id"] in ids
        assert chair["id"] in ids

        # 12. Non-owner cannot delete seller's item; owner can delete it
        temp = _create_item(client, seller_token, "Temp Lamp", "Furniture", 400)
        forbidden_del = client.delete(
            f"/api/items/{temp['id']}",
            headers={"Authorization": f"Bearer {buyer1_token}"},
        )
        assert forbidden_del.status_code == 403

        deleted = client.delete(
            f"/api/items/{temp['id']}",
            headers={"Authorization": f"Bearer {seller_token}"},
        )
        assert deleted.status_code == 204
        after_del = client.get("/api/items/auctions?q=Temp%20Lamp")
        assert after_del.status_code == 200
        assert all(i["id"] != temp["id"] for i in after_del.json())
