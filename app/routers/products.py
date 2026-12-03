from fastapi import APIRouter, Depends, HTTPException
from app.auth import require_auth
from app.database import db_session
from app.schemas import ProductCreate, ProductUpdate

router = APIRouter(prefix="/api/products", tags=["products"], dependencies=[Depends(require_auth)])


@router.get("")
def list_products(include_inactive: bool = False):
    with db_session() as conn:
        query = "SELECT * FROM products"
        if not include_inactive:
            query += " WHERE active = 1"
        query += " ORDER BY name COLLATE NOCASE ASC"
        rows = conn.execute(query).fetchall()
        result = []
        for r in rows:
            d = dict(r)
            d["active"] = bool(d["active"])
            result.append(d)
        return result


@router.post("", status_code=201)
def create_product(payload: ProductCreate):
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO products (name, description, default_price, active)
            VALUES (?, ?, ?, ?)
            """,
            (
                payload.name.strip(),
                payload.description.strip(),
                round(float(payload.default_price), 2),
                1 if payload.active else 0,
            ),
        )
        row = conn.execute("SELECT * FROM products WHERE id = ?", (cur.lastrowid,)).fetchone()
        d = dict(row)
        d["active"] = bool(d["active"])
        return d


@router.put("/{product_id}")
def update_product(product_id: int, payload: ProductUpdate):
    with db_session() as conn:
        existing = conn.execute("SELECT id FROM products WHERE id = ?", (product_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Serviço não encontrado.")
        conn.execute(
            """
            UPDATE products
            SET name = ?, description = ?, default_price = ?, active = ?
            WHERE id = ?
            """,
            (
                payload.name.strip(),
                payload.description.strip(),
                round(float(payload.default_price), 2),
                1 if payload.active else 0,
                product_id,
            ),
        )
        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        d = dict(row)
        d["active"] = bool(d["active"])
        return d


@router.delete("/{product_id}")
def delete_product(product_id: int):
    with db_session() as conn:
        existing = conn.execute("SELECT id FROM products WHERE id = ?", (product_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Serviço não encontrado.")
        conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
        return {"ok": True}
