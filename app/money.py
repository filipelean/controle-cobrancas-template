from decimal import Decimal, ROUND_HALF_UP


def cents(value):
    return int((Decimal(str(value or 0)) * 100).quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def invoice_shares(conn, invoice_id, total):
    rows = conn.execute(
        'SELECT id, professional, total_price FROM entries WHERE invoice_id = ? ORDER BY id',
        (invoice_id,),
    ).fetchall()
    weights = [(row['professional'], cents(row['total_price'])) for row in rows]
    weight_total = sum(weight for _, weight in weights)
    target = cents(total)
    if not weight_total:
        return {}
    portions = [(target * weight // weight_total, target * weight % weight_total) for _, weight in weights]
    remainder = target - sum(portion for portion, _ in portions)
    order = sorted(range(len(portions)), key=lambda index: (-portions[index][1], index))
    result = {}
    for index, (professional, _) in enumerate(weights):
        share = portions[index][0] + (1 if index in order[:remainder] else 0)
        result[professional] = result.get(professional, 0) + share
    return result
