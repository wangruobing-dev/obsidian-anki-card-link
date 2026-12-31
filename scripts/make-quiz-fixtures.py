"""Generates Excel/CSV fixtures under test-data/ for the quiz import tests.

Run:  python scripts/make-quiz-fixtures.py

Dependencies: openpyxl, Pillow, xlwt (pip install openpyxl pillow xlwt).
openpyxl and xlwt are independent writers, so the fixtures exercise real-world
OOXML and BIFF8 output instead of our own reader's assumptions.
"""

from io import BytesIO
from pathlib import Path

import xlwt
from openpyxl import Workbook
from openpyxl.drawing.image import Image as XLImage
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "test-data"
OUT.mkdir(exist_ok=True)


def png(color: str, size=(72, 36)) -> BytesIO:
    image = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(image)
    draw.rectangle((2, 2, size[0] - 3, size[1] - 3), outline=color, width=3)
    draw.line((4, size[1] - 5, size[0] - 5, 4), fill=color, width=2)
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    buffer.seek(0)
    return buffer


def standard() -> None:
    book = Workbook()

    sheet = book.active
    sheet.title = "单选多选"
    sheet.append(["题号", "题型", "题干", "选项A", "选项B", "选项C", "选项D", "正确答案", "答案解析"])
    sheet.append([1, "单选题", "中国的首都是？", "北京", "上海", "广州", "深圳", "A", "北京是中华人民共和国首都。"])
    sheet.append([None, None, None, None, None, None, None, None, None])
    sheet.append([2, "多选题", "下列属于水果的有？\n（多选）", "苹果", "香蕉", "胡萝卜", "土豆", "A,B", "苹果和香蕉是水果。\n胡萝卜和土豆是蔬菜。"])
    sheet.append([3, "单选题", "1 + 1 = ?\n计算题", 1, 2, 3, 4, "B", "基础算术。"])

    judge = book.create_sheet("判断与合并")
    judge.append(["序号", "类型", "题目内容", "选项", "答案", "解析"])
    judge.append([1, "判断题", "地球是圆的。", None, "对", "常识。"])
    judge.append([2, "判断题", "太阳从西边升起。", None, "×", "太阳东升西落。"])
    judge.append([3, "单选题", "下列颜色中不属于三原色的是？", "A. 红色 B. 黄色 C. 绿色 D. 蓝色", "C", "颜料三原色为红黄蓝。"])
    judge.append([4, "多选题", "合并选项多选：下列属于物理量的有？", "A、质量\nB、能量\nC、速度", "AB", "均为物理量。"])
    judge.append([None, None, "1. 水在标准大气压下 100℃ 沸腾。", None, "√", "标准大气压。"])
    judge.append([None, None, "2. 声音在真空中可以传播。", None, "×", "声音传播需要介质。"])
    judge.merge_cells("B6:B7")
    judge["B6"] = "判断题"

    mixed = book.create_sheet("混合布局")
    mixed.append(["2026 年事业单位职测题库"])
    mixed.merge_cells("A1:G1")
    mixed.append(["题目", "A", "B", "C", "D", "Answer", "Explanation"])
    mixed.append(["1. 我国最长的河流是？", "黄河", "长江", "珠江", "黑龙江", "B", "长江是我国第一长河。"])
    mixed.append(["2. 下列属于哺乳动物的是（ ）\nA. 鲸鱼 B. 鲨鱼 C. 鳄鱼", None, None, None, None, "A", "鲸鱼是哺乳动物。"])
    mixed.append(["3、判断：光的传播不需要介质。", "正确", "错误", None, None, "A", "光可以在真空中传播。"])

    # A worksheet with an unrelated layout is kept for the manual mapping tests.
    manual = book.create_sheet("杂乱表")
    manual.append(["列1", "列2", "列3", "列4", "列5", "列6"])
    manual.append(["1", "下列哪项是浏览器？", "Chrome", "Linux", "MySQL", "A"])
    manual.append(["2", "下列哪项是数据库？", "Nginx", "Redis", "Windows", "B"])
    manual.append(["3", "下列哪项是操作系统？", "Linux", "HTML", "Excel", "A"])

    book.save(OUT / "excel-standard.xlsx")


def images() -> None:
    book = Workbook()
    sheet = book.active
    sheet.title = "图形题"
    sheet.append(["题号", "题型", "题干", "选项A", "选项B", "选项C", "选项D", "正确答案", "答案解析"])
    sheet.append([1, "单选题", "观察下图，问号处应填？", "圆形", "三角形", "正方形", "五角星", "A", "按规律应为圆形。"])
    sheet.append([2, "单选题", "下列图形中对称轴最多的是？", "图一", "图二", "图三", "图四", "C", "图三为圆。"])
    sheet.append([3, "单选题", "选出正确的图形选项。", "甲", None, "丙", "丁", "B", "见图示。"])
    sheet.append([4, "判断题", "图 3 中阴影部分面积为 4。", "正确", "错误", None, None, "A", "由图可知。"])
    sheet.add_image(XLImage(png("#d03030")), "C2")
    sheet.add_image(XLImage(png("#3060d0")), "E4")
    sheet.add_image(XLImage(png("#30a050")), "I5")
    book.save(OUT / "excel-images.xlsx")


def csv_files() -> None:
    text = "\ufeff" + "\r\n".join([
        '题号,题干,A,B,C,D,答案,解析',
        '1,"植物进行光合作用的主要场所是？",叶绿体,线粒体,细胞核,液泡,A,"叶绿体含叶绿素，\n可进行光合作用。"',
        '2,"下列属于\n天体的是？",太阳,月球,地球,"以上都是","A,B,C,D","三者均为天体，答案全选。"',
        '',
    ])
    (OUT / "bank.csv").write_bytes(text.encode("utf-8"))
    gbk = "\r\n".join([
        "序号;题目;选项1;选项2;选项3;正确答案;解析",
        "1;我国最大的淡水湖是？;洞庭湖;鄱阳湖;太湖;AB;鄱阳湖位于江西省，太湖位于江苏。",
        "2;下列属于直辖市的是？;北京;上海;深圳;AB;深圳是广东省地级市。",
        "",
    ])
    (OUT / "bank-gbk.csv").write_bytes(gbk.encode("gb18030"))


def xls_files() -> None:
    book = xlwt.Workbook(encoding="utf-8")
    sheet = book.add_sheet("单选")
    headers = ["题号", "题型", "题干", "选项A", "选项B", "选项C", "选项D", "答案", "解析"]
    for col, value in enumerate(headers):
        sheet.write(0, col, value)
    rows = [
        [1, "单选题", "Excel 2003 文件的扩展名是？", ".xls", ".xlsx", ".doc", ".ppt", "A", "BIFF8 格式。"],
        [2, "多选题", "下列属于编程语言的有？", "Python", "Java", "HTML", "SQL", "ABD", "HTML 是标记语言。"],
    ]
    for r, row in enumerate(rows, start=1):
        for c, value in enumerate(row):
            sheet.write(r, c, value)
    # Merged 判断 type across two rows; numbers come from the stem prefix.
    sheet.write_merge(3, 4, 1, 1, "判断题")
    sheet.write(3, 2, "3. 判断：水的沸点是 100℃。")
    sheet.write(3, 7, "对")
    sheet.write(3, 8, "标准大气压下。")
    sheet.write(4, 2, "4. 判断：地球是宇宙的中心。")
    sheet.write(4, 7, "×")
    sheet.write(4, 8, "日心说否定了地心说。")
    sheet.write(5, 0, 5)
    sheet.write(5, 1, "单选题")
    sheet.write(5, 2, "数值题：2 × 3 = ?")
    sheet.write(5, 3, 5)
    sheet.write(5, 4, 6)
    sheet.write(5, 5, 7)
    sheet.write(5, 6, 8)
    sheet.write(5, 7, "C")
    sheet.write(5, 8, "2 × 3 = 6。")
    sheet.write(6, 0, 6)
    sheet.write(6, 1, "单选题")
    sheet.write(6, 2, "公式题：2 + 2 = ?")
    sheet.write(6, 3, 3)
    sheet.write(6, 4, 4)
    sheet.write(6, 5, 5)
    sheet.write(6, 6, xlwt.Formula("2+2"))
    sheet.write(6, 7, "D")
    sheet.write(6, 8, "2 + 2 = 4。")

    second = book.add_sheet("多选")
    for col, value in enumerate(["题干", "选项", "答案", "解析"]):
        second.write(0, col, value)
    second.write(1, 0, "多选：下列是偶数的是？")
    second.write(1, 1, "A、2 B、3 C、4 D、5")
    second.write(1, 2, "AC")
    second.write(1, 3, "2 和 4 是偶数。")
    book.save(str(OUT / "bank.xls"))


if __name__ == "__main__":
    standard()
    images()
    csv_files()
    xls_files()
    print("fixtures written to", OUT)
