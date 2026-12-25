"""淘宝客服 Agent 入口：识别意图并生成回复。"""
from chat_agent.intent import detect_intent
from chat_agent.tools.order_query import query_order


def handle_message(message: str, order_id: str = "") -> str:
    """处理一条用户消息，返回客服回复文本。"""
    intent = detect_intent(message)
    if intent == "order":
        result = query_order(order_id)
        if not result["found"]:
            return "没有查到订单，请提供正确的订单号。"
        return f"订单 {order_id} 当前状态：{result['status']}，预计 {result['eta']} 送达。"
    if intent == "refund":
        return "已为您登记退款申请，请在订单页确认退款原因。"
    return "正在为您转接人工客服，请稍候。"


if __name__ == "__main__":
    print(handle_message("我的订单到哪了", "A1001"))
