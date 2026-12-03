import base64
import html
from datetime import date, datetime
from pathlib import Path
from weasyprint import HTML

LOGO_PATH = Path(__file__).resolve().parent / "static" / "img" / "logo.svg"


def _get_logo_data_uri() -> str:
    if LOGO_PATH.exists():
        b64 = base64.b64encode(LOGO_PATH.read_bytes()).decode("ascii")
        return f"data:image/svg+xml;base64,{b64}"
    return ""


def fmt_brl(value: float) -> str:
    formatted = f"{value:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"R$ {formatted}"


def fmt_date_br(iso_str: str | None) -> str:
    if not iso_str:
        return "-"
    try:
        d = date.fromisoformat(iso_str[:10])
        return d.strftime("%d/%m/%Y")
    except Exception:
        return iso_str


def fmt_qty(value: float) -> str:
    if float(value).is_integer():
        return str(int(value))
    return f"{value:.2f}".replace(".", ",")


def generate_invoice_pdf(invoice: dict, client: dict, entries: list[dict], settings: dict) -> bytes:
    company_name = html.escape(settings.get("company_name") or "Minha Empresa")
    cnpj = html.escape(settings.get("cnpj") or "")
    owner_name = html.escape(settings.get("owner_name") or "")
    comp_email = html.escape(settings.get("email") or "")
    comp_phone = html.escape(settings.get("phone") or "")
    pix_key = html.escape(settings.get("pix_key") or "")
    pix_info = html.escape(settings.get("pix_info") or "")
    bank_info = html.escape(settings.get("bank_info") or "")
    pdf_footer = html.escape(settings.get("pdf_footer") or "Seu momento. Nossa forma de olhar.")

    client_name = html.escape(client.get("name") or "")
    client_company = html.escape(client.get("company_name") or "")
    client_doc = html.escape(client.get("document") or "")
    client_email = html.escape(client.get("email") or "")
    client_phone = html.escape(client.get("phone") or "")

    logo_uri = _get_logo_data_uri()
    logo_html = (
        f'<img src="{logo_uri}" alt="{company_name}" class="brand-logo" />'
        if logo_uri
        else f'<div class="brand-name">{company_name}</div>'
    )

    status_labels = {
        "ABERTA": ("Em Aberto", "#6a7658", "#e9ecdf"),
        "FECHADA": ("Aguardando Pagamento", "#9a5b13", "#fef3c7"),
        "PAGA": ("Pago", "#2d5a34", "#dcfce7"),
        "CANCELADA": ("Cancelada", "#9e2a2b", "#fee2e2"),
    }
    st_label, st_color, st_bg = status_labels.get(
        invoice.get("status", "ABERTA"), ("Em Aberto", "#6a7658", "#e9ecdf")
    )

    rows_html = []
    for item in entries:
        svc = html.escape(item.get("service_name") or "")
        notes = html.escape(item.get("notes") or "")
        prof_name = html.escape(item.get("professional_name") or "")
        prof_badge = f'<span class="badge-custom">{prof_name}</span>' if prof_name else ""
        item_disc = float(item.get("discount") or 0)
        disc_note = f'<div class="item-note">Desconto no item: - {fmt_brl(item_disc)}</div>' if item_disc > 0 else ""
        notes_block = f'<div class="item-note">{notes}</div>' if notes else ""
        badge = '<span class="badge-custom">Avulso</span>' if item.get("is_custom") else ""
        rows_html.append(
            f"""
            <tr>
                <td class="col-date">{fmt_date_br(item.get("execution_date"))}</td>
                <td class="col-service">
                    <div class="item-title">{svc} {badge} {prof_badge}</div>
                    {notes_block}
                    {disc_note}
                </td>
                <td class="col-qty">{fmt_qty(float(item.get("quantity", 1)))}</td>
                <td class="col-money">{fmt_brl(float(item.get("unit_price", 0)))}</td>
                <td class="col-money col-total">{fmt_brl(float(item.get("total_price", 0)))}</td>
            </tr>
            """
        )

    discount = float(invoice.get("discount") or 0)
    subtotal = float(invoice.get("subtotal") or 0)
    total = float(invoice.get("total") or 0)
    discount_row = (
        f"""
        <div class="summary-row">
            <span>Desconto</span>
            <span>- {fmt_brl(discount)}</span>
        </div>
        """
        if discount > 0
        else ""
    )

    notes_inv = html.escape(invoice.get("notes") or "")
    notes_section = (
        f"""
        <div class="notes-box">
            <div class="section-label">Observações</div>
            <p>{notes_inv}</p>
        </div>
        """
        if notes_inv
        else ""
    )

    payment_blocks = []
    if pix_key:
        pix_extra = f"<div class='pay-sub'>{pix_info}</div>" if pix_info else ""
        payment_blocks.append(
            f"<div class='pay-item'><span class='pay-label'>Chave PIX:</span> <strong>{pix_key}</strong>{pix_extra}</div>"
        )
    if bank_info:
        payment_blocks.append(
            f"<div class='pay-item'><span class='pay-label'>Dados Bancários:</span> {bank_info}</div>"
        )

    payment_html = (
        f"""
        <div class="payment-box">
            <div class="section-label">Dados para Pagamento</div>
            {''.join(payment_blocks)}
        </div>
        """
        if payment_blocks
        else ""
    )

    generated_at = datetime.now().strftime("%d/%m/%Y às %H:%M")

    html_content = f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  @page {{
    size: A4;
    margin: 16mm 16mm 16mm 16mm;
    background: #fbfaf7;
  }}
  * {{
    box-sizing: border-box;
  }}
  body {{
    font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    background-color: #fbfaf7;
    color: #272a24;
    font-size: 11px;
    line-height: 1.5;
    margin: 0;
  }}
  .top-rule {{
    height: 3px;
    background: #6a7658;
    border-radius: 2px;
    margin-bottom: 16px;
  }}
  .header {{
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    padding-bottom: 18px;
    border-bottom: 1px solid #dcded3;
    margin-bottom: 20px;
  }}
  .brand-logo {{
    height: 44px;
    width: auto;
    margin-bottom: 6px;
  }}
  .brand-name {{
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.03em;
    color: #272a24;
    margin: 0 0 4px 0;
  }}
  .brand-meta {{
    font-size: 9.8px;
    color: #797d72;
    line-height: 1.5;
  }}
  .doc-info {{
    text-align: right;
  }}
  .doc-title {{
    font-size: 9.5px;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: #6a7658;
    font-weight: 600;
  }}
  .doc-subtitle {{
    font-family: Georgia, "Times New Roman", serif;
    font-style: italic;
    font-size: 11px;
    color: #6a7658;
    margin-top: 1px;
  }}
  .doc-number {{
    font-size: 18px;
    font-weight: 600;
    color: #272a24;
    margin: 2px 0 6px 0;
    letter-spacing: -0.02em;
  }}
  .status-pill {{
    display: inline-block;
    padding: 3px 11px;
    border-radius: 999px;
    font-size: 9.5px;
    font-weight: 600;
    color: {st_color};
    background-color: {st_bg};
    border: 1px solid #dcded3;
  }}
  .cards-grid {{
    display: flex;
    gap: 14px;
    margin-bottom: 20px;
  }}
  .info-card {{
    flex: 1;
    background: #f4f3ee;
    border: 1px solid #dcded3;
    border-radius: 12px;
    padding: 12px 14px;
  }}
  .section-label {{
    font-size: 8.8px;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: #6a7658;
    font-weight: 600;
    margin-bottom: 6px;
  }}
  .client-name {{
    font-size: 13px;
    font-weight: 600;
    color: #272a24;
    margin-bottom: 2px;
  }}
  .muted {{
    color: #797d72;
    font-size: 10px;
  }}
  .cycle-row {{
    display: flex;
    justify-content: space-between;
    margin-bottom: 4px;
    font-size: 10.5px;
    color: #797d72;
  }}
  .cycle-row strong {{
    color: #272a24;
  }}
  table {{
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 18px;
  }}
  thead th {{
    text-align: left;
    font-size: 8.8px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #6a7658;
    font-weight: 600;
    padding: 9px 8px;
    background: #f4f3ee;
    border-top: 1px solid #dcded3;
    border-bottom: 1px solid #dcded3;
  }}
  tbody td {{
    padding: 10px 8px;
    border-bottom: 1px solid #e6e7de;
    vertical-align: top;
  }}
  .col-date {{
    width: 76px;
    color: #797d72;
    white-space: nowrap;
  }}
  .col-qty {{
    width: 48px;
    text-align: center;
  }}
  thead th.col-qty {{
    text-align: center;
  }}
  .col-money {{
    width: 92px;
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }}
  thead th.col-money {{
    text-align: right;
  }}
  .col-total {{
    font-weight: 600;
    color: #272a24;
  }}
  .item-title {{
    font-weight: 600;
    color: #272a24;
  }}
  .item-note {{
    font-size: 9.8px;
    color: #797d72;
    margin-top: 2px;
  }}
  .badge-custom {{
    display: inline-block;
    font-size: 8px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 6px;
    background: #e9ecdf;
    color: #6a7658;
    margin-left: 4px;
    vertical-align: middle;
  }}
  .bottom-grid {{
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 18px;
    margin-top: 8px;
  }}
  .left-col {{
    flex: 1.3;
  }}
  .summary-box {{
    flex: 0.9;
    background: #e9ecdf;
    border: 1px solid #dcded3;
    border-radius: 12px;
    padding: 14px 16px;
  }}
  .summary-row {{
    display: flex;
    justify-content: space-between;
    margin-bottom: 6px;
    color: #797d72;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }}
  .summary-total {{
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding-top: 8px;
    margin-top: 8px;
    border-top: 1px solid #c9ccbe;
    font-size: 15px;
    font-weight: 700;
    color: #272a24;
    font-variant-numeric: tabular-nums;
  }}
  .payment-box, .notes-box {{
    background: #f4f3ee;
    border: 1px solid #dcded3;
    border-radius: 12px;
    padding: 12px 14px;
    margin-bottom: 10px;
  }}
  .pay-item {{
    font-size: 10.5px;
    margin-bottom: 4px;
  }}
  .pay-label {{
    color: #797d72;
  }}
  .pay-sub {{
    font-size: 9.5px;
    color: #797d72;
    margin-top: 2px;
  }}
  .notes-box p {{
    margin: 0;
    color: #272a24;
    font-size: 10px;
  }}
  .footer {{
    margin-top: 28px;
    padding-top: 12px;
    border-top: 1px solid #dcded3;
    display: flex;
    justify-content: space-between;
    font-size: 9.5px;
    color: #797d72;
  }}
  .footer-editorial {{
    font-family: Georgia, "Times New Roman", serif;
    font-style: italic;
    color: #6a7658;
  }}
</style>
</head>
<body>
  <div class="top-rule"></div>
  <div class="header">
    <div>
      {logo_html}
      <div class="brand-meta">
        {f"<div>{owner_name}</div>" if owner_name else ""}
        {f"<div>CNPJ: {cnpj}</div>" if cnpj else ""}
        {f"<div>{comp_email} {('· ' + comp_phone) if comp_phone else ''}</div>" if (comp_email or comp_phone) else ""}
      </div>
    </div>
    <div class="doc-info">
      <div class="doc-title">Relatório de Serviços</div>
      
      <div class="doc-number">#{invoice['id']:04d}</div>
      <span class="status-pill">{st_label}</span>
    </div>
  </div>

  <div class="cards-grid">
    <div class="info-card">
      <div class="section-label">Cliente</div>
      <div class="client-name">{client_name}</div>
      {f"<div class='muted'>{client_company}</div>" if client_company else ""}
      {f"<div class='muted'>CPF/CNPJ: {client_doc}</div>" if client_doc else ""}
      {f"<div class='muted'>{client_email}</div>" if client_email else ""}
      {f"<div class='muted'>{client_phone}</div>" if client_phone else ""}
    </div>
    <div class="info-card">
      <div class="section-label">Detalhes do Ciclo</div>
      <div class="cycle-row"><span>Referência:</span><strong>{html.escape(invoice.get('reference_month', ''))}</strong></div>
      <div class="cycle-row"><span>Período:</span><strong>{fmt_date_br(invoice.get('cycle_start'))} a {fmt_date_br(invoice.get('cycle_end'))}</strong></div>
      <div class="cycle-row"><span>Cobrança / Venc.:</span><strong>{fmt_date_br(invoice.get('due_date'))}</strong></div>
      <div class="cycle-row"><span>Itens lançados:</span><strong>{len(entries)}</strong></div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Data</th>
        <th>Serviço / Descrição</th>
        <th class="col-qty">Qtd</th>
        <th class="col-money">Valor Unit.</th>
        <th class="col-money">Subtotal</th>
      </tr>
    </thead>
    <tbody>
      {''.join(rows_html) if rows_html else '<tr><td colspan="5" style="text-align:center;color:#797d72;padding:20px;">Nenhum serviço lançado neste período.</td></tr>'}
    </tbody>
  </table>

  <div class="bottom-grid">
    <div class="left-col">
      {payment_html}
      {notes_section}
    </div>
    <div class="summary-box">
      <div class="section-label">Resumo</div>
      <div class="summary-row">
        <span>Subtotal</span>
        <span>{fmt_brl(subtotal)}</span>
      </div>
      {discount_row}
      <div class="summary-total">
        <span>Total</span>
        <span>{fmt_brl(total)}</span>
      </div>
    </div>
  </div>

  <div class="footer">
    <div class="footer-editorial">{pdf_footer}</div>
    <div>Emitido em {generated_at}</div>
  </div>
</body>
</html>
"""
    return HTML(string=html_content).write_pdf()


def generate_professional_report_pdf(prof_name: str, reference_month: str, entries: list[dict], settings: dict) -> bytes:
    company_name = html.escape(settings.get("company_name") or "Minha Empresa")
    logo_uri = _get_logo_data_uri()
    logo_html = (
        f'<img src="{logo_uri}" alt="{company_name}" class="brand-logo" />'
        if logo_uri
        else f'<div class="brand-name">{company_name}</div>'
    )
    safe_prof = html.escape(prof_name)
    safe_ref = html.escape(reference_month)
    total = round(sum(float(e.get("total_price") or 0) for e in entries), 2)
    generated_at = datetime.now().strftime("%d/%m/%Y às %H:%M")

    rows_html = []
    for item in entries:
        svc = html.escape(item.get("service_name") or "")
        cli = html.escape(item.get("client_name") or "")
        notes = html.escape(item.get("notes") or "")
        notes_block = f'<div class="item-note">{notes}</div>' if notes else ""
        rows_html.append(
            f"""
            <tr>
                <td class="col-date">{fmt_date_br(item.get("execution_date"))}</td>
                <td><strong>{cli}</strong></td>
                <td>
                    <div class="item-title">{svc}</div>
                    {notes_block}
                </td>
                <td class="col-qty">{fmt_qty(float(item.get("quantity", 1)))}</td>
                <td class="col-money col-total">{fmt_brl(float(item.get("total_price", 0)))}</td>
            </tr>
            """
        )

    html_content = f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  @page {{ size: A4; margin: 16mm; background: #fbfaf7; }}
  * {{ box-sizing: border-box; }}
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif; background: #fbfaf7; color: #272a24; font-size: 11px; line-height: 1.5; margin: 0; }}
  .top-rule {{ height: 3px; background: #6a7658; border-radius: 2px; margin-bottom: 16px; }}
  .header {{ display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 18px; border-bottom: 1px solid #dcded3; margin-bottom: 20px; }}
  .brand-logo {{ height: 44px; width: auto; }}
  .doc-info {{ text-align: right; }}
  .doc-title {{ font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.12em; color: #6a7658; font-weight: 600; }}
  .doc-number {{ font-size: 18px; font-weight: 600; color: #272a24; margin: 2px 0; }}
  .muted {{ color: #797d72; font-size: 10px; }}
  table {{ width: 100%; border-collapse: collapse; margin-bottom: 18px; }}
  thead th {{ text-align: left; font-size: 8.8px; text-transform: uppercase; letter-spacing: 0.08em; color: #6a7658; font-weight: 600; padding: 9px 8px; background: #f4f3ee; border-top: 1px solid #dcded3; border-bottom: 1px solid #dcded3; }}
  tbody td {{ padding: 10px 8px; border-bottom: 1px solid #e6e7de; vertical-align: top; }}
  .col-date {{ width: 76px; color: #797d72; white-space: nowrap; }}
  .col-qty {{ width: 48px; text-align: center; }}
  thead th.col-qty {{ text-align: center; }}
  .col-money {{ width: 92px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }}
  thead th.col-money {{ text-align: right; }}
  .col-total {{ font-weight: 600; color: #272a24; }}
  .item-title {{ font-weight: 600; color: #272a24; }}
  .item-note {{ font-size: 9.8px; color: #797d72; margin-top: 2px; }}
  .summary-box {{ margin-left: auto; width: 260px; background: #e9ecdf; border: 1px solid #dcded3; border-radius: 12px; padding: 14px 16px; }}
  .summary-total {{ display: flex; justify-content: space-between; font-size: 15px; font-weight: 700; color: #272a24; font-variant-numeric: tabular-nums; }}
  .footer {{ margin-top: 28px; padding-top: 12px; border-top: 1px solid #dcded3; display: flex; justify-content: space-between; font-size: 9.5px; color: #797d72; }}
</style>
</head>
<body>
  <div class="top-rule"></div>
  <div class="header">
    <div>{logo_html}</div>
    <div class="doc-info">
      <div class="doc-title">Relatório por Profissional</div>
      <div class="doc-number">{safe_prof}</div>
      <div class="muted">Período: {safe_ref} · {len(entries)} serviços</div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Data</th>
        <th>Cliente</th>
        <th>Serviço / Descrição</th>
        <th class="col-qty">Qtd</th>
        <th class="col-money">Total</th>
      </tr>
    </thead>
    <tbody>
      {''.join(rows_html) if rows_html else '<tr><td colspan="5" style="text-align:center;color:#797d72;padding:20px;">Nenhum serviço registrado para este filtro.</td></tr>'}
    </tbody>
  </table>
  <div class="summary-box">
    <div class="summary-total">
      <span>Total ({safe_prof})</span>
      <span>{fmt_brl(total)}</span>
    </div>
  </div>
  <div class="footer">
    <div>Controle Interno</div>
    <div>Emitido em {generated_at}</div>
  </div>
</body>
</html>
"""
    return HTML(string=html_content).write_pdf()


def generate_reimbursement_pdf(payer_label: str, period_label: str, items: list[dict], settings: dict) -> bytes:
    company_name = html.escape(settings.get("company_name") or "Minha Empresa")
    cnpj = html.escape(settings.get("cnpj") or "")
    pix_key = html.escape(settings.get("pix_key") or "")
    pix_info = html.escape(settings.get("pix_info") or "")
    logo_uri = _get_logo_data_uri()
    logo_html = (
        f'<img src="{logo_uri}" alt="{company_name}" class="brand-logo" />'
        if logo_uri
        else f'<div class="brand-name">{company_name}</div>'
    )
    safe_payer = html.escape(payer_label)
    safe_period = html.escape(period_label)
    total = round(sum(float(i.get("amount") or 0) for i in items), 2)
    generated_at = datetime.now().strftime("%d/%m/%Y às %H:%M")

    rows_html = []
    for it in items:
        desc = html.escape(it.get("description") or "")
        reason = html.escape(it.get("reason") or "")
        card = html.escape(it.get("card_label") or "-")
        month_ref = html.escape(it.get("month_ref") or "")
        due_label = html.escape(fmt_date_br(it["due_date"])) if it.get("due_date") else f"{month_ref} (dia programado {it.get('due_day', '-')})"
        status_txt = "Reembolsado" if it.get("reimbursed") else "Pendente"
        reason_block = f'<div class="item-note">Motivo: {reason}</div>' if reason else ""
        rows_html.append(
            f"""
            <tr>
                <td class="col-date">{due_label}</td>
                <td>
                    <div class="item-title">{desc}</div>
                    {reason_block}
                </td>
                <td>{card}</td>
                <td>{status_txt}</td>
                <td class="col-money col-total">{fmt_brl(float(it.get("amount", 0)))}</td>
            </tr>
            """
        )

    pix_box = (
        f"""
        <div class="payment-box">
            <div class="section-label">Dados para Reembolso (PIX)</div>
            <div class="pay-item">Chave PIX: <strong>{pix_key}</strong></div>
            {f"<div class='pay-sub'>{pix_info}</div>" if pix_info else ""}
        </div>
        """
        if pix_key
        else ""
    )

    html_content = f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  @page {{ size: A4; margin: 16mm; background: #fbfaf7; }}
  * {{ box-sizing: border-box; }}
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif; background: #fbfaf7; color: #272a24; font-size: 11px; line-height: 1.5; margin: 0; }}
  .top-rule {{ height: 3px; background: #6a7658; border-radius: 2px; margin-bottom: 16px; }}
  .header {{ display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 18px; border-bottom: 1px solid #dcded3; margin-bottom: 20px; }}
  .brand-logo {{ height: 44px; width: auto; margin-bottom: 4px; }}
  .brand-meta {{ font-size: 9.8px; color: #797d72; }}
  .doc-info {{ text-align: right; }}
  .doc-title {{ font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.12em; color: #6a7658; font-weight: 600; }}
  .doc-number {{ font-size: 18px; font-weight: 600; color: #272a24; margin: 2px 0; }}
  .muted {{ color: #797d72; font-size: 10px; }}
  table {{ width: 100%; border-collapse: collapse; margin-bottom: 18px; }}
  thead th {{ text-align: left; font-size: 8.8px; text-transform: uppercase; letter-spacing: 0.08em; color: #6a7658; font-weight: 600; padding: 9px 8px; background: #f4f3ee; border-top: 1px solid #dcded3; border-bottom: 1px solid #dcded3; }}
  tbody td {{ padding: 10px 8px; border-bottom: 1px solid #e6e7de; vertical-align: top; }}
  .col-date {{ width: 92px; color: #797d72; white-space: nowrap; }}
  .col-money {{ width: 92px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }}
  thead th.col-money {{ text-align: right; }}
  .col-total {{ font-weight: 600; color: #272a24; }}
  .item-title {{ font-weight: 600; color: #272a24; }}
  .item-note {{ font-size: 9.8px; color: #797d72; margin-top: 2px; }}
  .bottom-grid {{ display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; }}
  .payment-box {{ flex: 1.2; background: #f4f3ee; border: 1px solid #dcded3; border-radius: 12px; padding: 12px 14px; }}
  .section-label {{ font-size: 8.8px; text-transform: uppercase; letter-spacing: 0.1em; color: #6a7658; font-weight: 600; margin-bottom: 6px; }}
  .pay-item {{ font-size: 10.5px; }}
  .pay-sub {{ font-size: 9.5px; color: #797d72; margin-top: 2px; }}
  .summary-box {{ flex: 0.9; background: #e9ecdf; border: 1px solid #dcded3; border-radius: 12px; padding: 14px 16px; }}
  .summary-total {{ display: flex; justify-content: space-between; font-size: 15px; font-weight: 700; color: #272a24; font-variant-numeric: tabular-nums; }}
  .footer {{ margin-top: 28px; padding-top: 12px; border-top: 1px solid #dcded3; display: flex; justify-content: space-between; font-size: 9.5px; color: #797d72; }}
</style>
</head>
<body>
  <div class="top-rule"></div>
  <div class="header">
    <div>
      {logo_html}
      <div class="brand-meta">{f"CNPJ: {cnpj}" if cnpj else ""}</div>
    </div>
    <div class="doc-info">
      <div class="doc-title">Relatório de Reembolso</div>
      <div class="doc-number">{safe_payer}</div>
      <div class="muted">Período: {safe_period} · {len(items)} despesas</div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Competência</th>
        <th>Despesa / Motivo</th>
        <th>Pagamento</th>
        <th>Status</th>
        <th class="col-money">Valor</th>
      </tr>
    </thead>
    <tbody>
      {''.join(rows_html) if rows_html else '<tr><td colspan="5" style="text-align:center;color:#797d72;padding:20px;">Nenhuma despesa reembolsável encontrada.</td></tr>'}
    </tbody>
  </table>
  <div class="bottom-grid">
    {pix_box if pix_box else '<div style="flex:1.2"></div>'}
    <div class="summary-box">
      <div class="summary-total">
        <span>Total a Reembolsar</span>
        <span>{fmt_brl(total)}</span>
      </div>
    </div>
  </div>
  <div class="footer">
    <div>Reembolso de Despesas</div>
    <div>Emitido em {generated_at}</div>
  </div>
</body>
</html>
"""
    return HTML(string=html_content).write_pdf()
