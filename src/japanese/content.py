"""Editorial task pointers and original worksheets for Irodori study."""
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[2]
SOURCE = "https://www.irodori.jpf.go.jp/pre-intermediate/pdf.html"
POLICY = "https://www.irodori.jpf.go.jp/privacy.html"
ANIME = "https://anime-manga.jp/en/character-expressions/character-lineup"
READING = "https://tadoku.org/japanese/en/free-books-en/"

def public_unit(unit):
    return {key:value for key,value in unit.items() if key not in {'answer','explanation'}}

# The examples below are original worksheets, not quotations from the textbook.
UNITS = [
    dict(id="01-confirm", title="听懂爱好，确认没听清的信息", lesson=1, page=1,
         steps=["听 01-01～01-04，记录四个人各自喜欢的运动。", "第二遍记录他们喜欢或不喜欢的理由。", "阅读第3页，留意 ～でしたっけ 的确认语气。"],
         grammar="～でしたっけ 用来确认曾经知道、现在记不清的信息；它不等同于单纯询问新信息。",
         example="集合は何時でしたっけ。", translation="集合是几点来着？",
         question="想确认自己忘记的集合时间，哪句更合适？", options=["集合は何時でしたっけ。", "集合は何時にしました。"], answer=0,
         explanation="でしたっけ 带有回忆并向对方确认的语气。", tracks=[1, 2, 3, 4, 5]),
    dict(id="01-invite", title="听懂邀请与活动安排", lesson=1, page=4,
         steps=["听 01-06～01-09，分别记下活动、时间和地点。", "阅读第6～7页的邀请表达。", "用自己的兴趣写一句邀请，不必照抄教材。"],
         grammar="～んですけど 可以先说明背景，再提出邀请；语气通常比直接要求更柔和。",
         example="週末に映画を見に行くんですけど、一緒にどうですか。", translation="周末我打算去看电影，你要一起吗？",
         question="句子里的 一緒にどうですか 在做什么？", options=["询问电影评价", "邀请对方一起去"], answer=1,
         explanation="一緒にどうですか 是结合前文活动提出邀请。", tracks=[6, 7, 8, 9, 10, 11]),
    dict(id="01-message", title="阅读并写一条取消约定的消息", lesson=1, page=9,
         steps=["阅读第9～11页的消息示例和写作活动。", "找出约定、取消原因和结尾表达。", "写三句自己的消息：说明原因、取消约定、提出下次安排。"],
         grammar="～ので 常用于说明原因。根据与对方的关系选择礼貌程度，不能只靠中文逐字转换。",
         example="用事ができたので、今日は行けません。また今度、一緒に行きましょう。", translation="临时有事，今天去不了了。下次再一起去吧。",
         question="说话人今天能参加吗？", options=["能参加", "不能参加"], answer=1,
         explanation="行けません 是不能去。", tracks=[]),
    dict(id="02-impressions", title="听懂作品感想与比较", lesson=2, page=1,
         steps=["阅读第2课第1～5页的作品感想活动。", "用官方播放器听对应录音，区分总体感想和具体理由。", "写出自己喜欢的一部作品及一个理由。"],
         grammar="～し 可以列举理由或性质，往往暗示还有其他理由。评价作品时需要保留具体依据。",
         example="このアニメは音楽もいいし、キャラクターも魅力的です。", translation="这部动画音乐好，角色也很有魅力。",
         question="说话人提到了哪两个优点？", options=["音乐和角色", "价格和长度"], answer=0,
         explanation="音楽 指音乐，キャラクター 指角色。", tracks=[]),
    dict(id="02-taste", title="读懂兴趣话题与简短回应", lesson=2, page=6,
         steps=["阅读第6～11页的兴趣交流任务。", "记录引入话题、回应和解释喜好的表达。", "用自己的话说明喜欢看、听或玩的内容。"],
         grammar="动词普通形＋の 可以把动作名词化，例如見るのが好きです。这里的 の 不能直接省略。",
         example="休みの日は、ゲームをするのが好きです。", translation="休息日我喜欢玩游戏。",
         question="游戏动作如何与 が好きです 连接？", options=["するが好きです", "するのが好きです"], answer=1,
         explanation="するの 将动作名词化。", tracks=[]),
    dict(id="02-story", title="理解角色、原作和剧情介绍", lesson=2, page=12,
         steps=["阅读第12～16页，找出介绍作品时说明的几个方面。", "阅读第21页的作品相关词汇。", "用两句日语介绍一部作品，说明内容和你喜欢的原因。"],
         grammar="普通形＋って＋名词 可以在口语中介绍内容；更正式的表达常用 という。要与引用用法结合上下文区分。",
         example="仲間と冒険するってゲームです。", translation="是一个和伙伴一起冒险的游戏。",
         question="这里的 って游戏です 在介绍什么？", options=["游戏的内容", "游戏的售价"], answer=0,
         explanation="前面的普通形说明游戏内容。", tracks=[]),
    dict(id="02-recap", title="回顾一周，独立表达作品感想", lesson=2, page=21,
         steps=["复习第21～24页的词汇与语法说明。", "不看笔记，写出确认、邀请和介绍作品各一句。", "重做本周最困难的一题，再选择感兴趣的角色表达活动。"],
         grammar="先确认上下文，再区分角色称呼、引用和语气。熟悉作品不等于已经理解其中每一句日语。",
         example="原作を読んでから、アニメも見たくなりました。", translation="读过原作之后，也想看动画了。",
         question="说话人先做了什么？", options=["看动画", "读原作"], answer=1,
         explanation="～てから 表示前一个动作完成之后。", tracks=[]),
]

STARTER_WORDS = [
    ("得意", "とくい", "擅长", "日本語が得意です。"),
    ("苦手", "にがて", "不擅长；不太喜欢", "早起きが苦手です。"),
    ("誘う", "さそう", "邀请", "友達を映画に誘います。"),
    ("約束", "やくそく", "约定", "約束の時間を確認します。"),
    ("主人公", "しゅじんこう", "主人公", "主人公は学生です。"),
    ("原作", "げんさく", "原作", "原作も読んでみたいです。"),
    ("共感", "きょうかん", "共鸣；认同", "主人公の気持ちに共感しました。"),
]

COURSE_PATH=Path(__file__).with_name('course.json')
COURSE_DATA=json.loads(COURSE_PATH.read_text(encoding='utf-8')) if COURSE_PATH.exists() else {'lessons':[],'units':[]}
UNITS.extend(COURSE_DATA['units'])

def catalog():
    return {"title": "いろどり 初中級", "level": "A2/B1", "source": SOURCE,
            "policy": POLICY, "credit": "出典：国際交流基金『いろどり 生活の日本語』。中文指引与例题为本站编写。",
            "units": [public_unit(unit) for unit in UNITS], "lessons": COURSE_DATA['lessons'], "external": [
                {"title": "动漫角色与场景表达", "url": ANIME, "kind": "官方在线活动"},
                {"title": "Tadoku 分级阅读", "url": READING, "kind": "官方读物入口"}],
            "assets": json.loads((ROOT / "src/japanese/assets.json").read_text(encoding="utf-8"))
            if (ROOT / "src/japanese/assets.json").exists() else {}}
