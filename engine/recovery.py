"""Close interrupted tool groups without replaying their side effects."""

import json


def close_interrupted_calls(messages, active_call):
    last = next(
        (
            i
            for i in range(len(messages) - 1, -1, -1)
            if messages[i].get("role") == "assistant"
        ),
        None,
    )
    if last is None:
        return
    done = {
        m.get("tool_call_id") for m in messages[last + 1 :] if m.get("role") == "tool"
    }
    for call in messages[last].get("tool_calls") or []:
        if call["id"] in done:
            continue
        uncertain = call["id"] == active_call
        messages.append(
            {
                "role": "tool",
                "tool_call_id": call["id"],
                "content": json.dumps(
                    {
                        "status": "interrupted" if uncertain else "not_executed",
                        "instruction": (
                            "执行被中断，动作可能已发生；不得直接重放窗口动作，先重新观察。"
                            "检查已有材料和整理正文后再决定下一步。"
                            if uncertain
                            else "本次调用尚未开始；按当前状态重新决定是否需要。"
                        ),
                    },
                    ensure_ascii=False,
                ),
            }
        )


def resume_instruction(question, state):
    return {
        "role": "user",
        "content": json.dumps(
            {
                "resume": "继续此前中断的审查，已完成工具结果和工作摘要仍有效。"
                "窗口观察已失效，操作前须重新观察，不自动重放已执行或状态不明的动作。"
                "缺失的图像或原文须重新读取，不根据读取编号猜测内容。",
                "additional_request": question,
                "state": state,
            },
            ensure_ascii=False,
        ),
    }
