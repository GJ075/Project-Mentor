"""订单查询工具：根据订单号返回模拟订单状态。"""

ORDERS = {
    "A1001": {"status": "已发货", "carrier": "顺丰", "eta": "明天"},
    "A1002": {"status": "待付款", "carrier": "", "eta": ""},
}


def query_order(order_id: str) -> dict:
    """查询订单，不存在时返回 not_found。"""
    order = ORDERS.get((order_id or "").strip().upper())
    if not order:
        return {"found": False, "status": "未找到订单"}
    return {"found": True, **order}
