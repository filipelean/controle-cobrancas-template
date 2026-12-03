from datetime import date
from typing import Optional
from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str
    password: str


class ClientCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    company_name: str = ""
    document: str = ""
    email: str = ""
    phone: str = ""
    closing_day: int = Field(15, ge=1, le=31)
    color: str = "#0071e3"
    notes: str = ""
    active: bool = True


class ClientUpdate(ClientCreate):
    pass


class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    description: str = ""
    default_price: float = Field(0.0, ge=0)
    active: bool = True


class ProductUpdate(ProductCreate):
    pass


class EntryCreate(BaseModel):
    client_id: int
    product_id: Optional[int] = None
    is_custom: bool = False
    service_name: str = Field(..., min_length=1, max_length=200)
    execution_date: str
    quantity: float = Field(1.0, gt=0)
    unit_price: float = Field(..., ge=0)
    discount: float = Field(0.0, ge=0)
    billing_month: Optional[str] = None
    professional: str = "user1"
    notes: str = ""


class EntryUpdate(EntryCreate):
    pass


class InvoiceGenerateRequest(BaseModel):
    client_id: int
    reference_month: Optional[str] = None  # YYYY-MM
    cycle_start: str
    cycle_end: str
    due_date: Optional[str] = None
    discount: float = Field(0.0, ge=0)
    professional: Optional[str] = None
    notes: str = ""
    entry_ids: Optional[list[int]] = None


class InvoiceStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(ABERTA|FECHADA|PAGA|CANCELADA)$")
    discount: Optional[float] = Field(None, ge=0)
    notes: Optional[str] = None


class SettingsUpdate(BaseModel):
    company_name: str = Field(..., min_length=1)
    cnpj: str = ""
    owner_name: str = ""
    email: str = ""
    phone: str = ""
    pix_key: str = ""
    pix_info: str = ""
    bank_info: str = ""
    pdf_footer: str = ""


class CustomHolidayCreate(BaseModel):
    date: str
    description: str = Field(..., min_length=1, max_length=120)


class CardCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    owner: str = Field("user1", pattern="^(user1|user2)$")
    due_day: int = Field(10, ge=1, le=31)
    color: str = "#5856d6"
    image_url: str = ""


class CardUpdate(CardCreate):
    pass


class DebtCreate(BaseModel):
    description: str = Field(..., min_length=1, max_length=180)
    reason: str = ""
    responsible: str = Field("user1", pattern="^(user1|user2|shared)$")
    debt_type: str = Field("FIXED", pattern="^(FIXED|INSTALLMENT)$")
    amount: float = Field(..., ge=0)
    total_installments: int = Field(1, ge=1, le=120)
    starting_installment: int = Field(1, ge=1, le=120)
    start_month: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    due_day: int = Field(10, ge=1, le=31)
    card_id: Optional[int] = None
    is_reimbursable: bool = False
    reimburse_client_id: Optional[int] = None
    reimburse_payer_name: str = ""
    reimburse_all_installments: bool = True
    active: bool = True


class DebtUpdate(DebtCreate):
    pass


class DebtTogglePay(BaseModel):
    month: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    paid_on: date | None = None
    expected_amount_cents: int | None = Field(None, ge=0)


class CardPayment(BaseModel):
    month: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    paid_on: date
    expected_amount_cents: int = Field(..., ge=0)
