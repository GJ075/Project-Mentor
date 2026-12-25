"""客服消息意图识别：订单查询、退款、人工转接。"""

ORDER_KEYWORDS = ["订单", "物流", "快递", "发货", "到哪"]
REFUND_KEYWORDS = ["退款", "退货", "退钱"]


def detect_intent(message: str) -> str:
    """根据关键词判断用户消息意图。"""
    text = (message or "").strip()
    if any(word in text for word in REFUND_KEYWORDS):
        return "refund"
    if any(word in text for word in ORDER_KEYWORDS):
        return "order"
    return "human"
