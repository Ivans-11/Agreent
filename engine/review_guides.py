"""Curated, on-demand analysis aids; never treat these as agreement evidence."""

from importlib.resources import files


GUIDE_CATALOG = (
    (
        "platform_terms",
        "平台与账号服务条款",
        "注册和使用条件、账号限制、规则变更、停服与争议处理。",
    ),
    (
        "subscription_billing",
        "会员、订阅与退款",
        "价格、试用、自动续费、取消时间、权益期限和退款渠道。",
    ),
    (
        "content_rights",
        "用户内容与知识产权",
        "内容归属、平台授权、再发布、商业使用、删除后效力和 AI 训练。",
    ),
    (
        "privacy_data",
        "隐私与个人信息处理",
        "收集目的、权限、共享、保存期限、用户权利和退出方式。",
    ),
    (
        "software_licenses",
        "软件许可与开源义务",
        "教育／个人／商业用途、设备和用户数、修改分发、第三方组件及终止。",
    ),
    (
        "ai_service_terms",
        "生成式 AI 服务条款",
        "输入输出权利、模型改进、人工处理、输出限制、商用与披露要求。",
    ),
)

_GUIDES = {guide_id: (title, summary) for guide_id, title, summary in GUIDE_CATALOG}


def list_review_guides():
    return [
        {"guide_id": guide_id, "title": title, "when_to_use": summary}
        for guide_id, title, summary in GUIDE_CATALOG
    ]


def read_review_guide(guide_id: str):
    entry = _GUIDES.get(guide_id)
    if not entry:
        raise ValueError("没有这个内置审查指引。")
    title, summary = entry
    content = (
        files("engine").joinpath("guides", f"{guide_id}.md").read_text(encoding="utf-8")
    )
    return {
        "guide_id": guide_id,
        "title": title,
        "when_to_use": summary,
        "content": content,
        "notice": "这是内部分析清单，不是用户协议或外部证据。不得将其作为 finding、事实或 citation。",
    }
