"""
Initial seed data extracted directly from the user's Excel file
'DANH SÁCH HÀNG HÓA, DỊCH VỤ' with sample bin locations and
import/export history so the web app works immediately out of the box.
Users can upload their full .xlsx file anytime to load all 3,054+ rows.
"""

SEED_ITEMS = [
    # (code, name, item_type, category, unit, stock, min_stock, warehouse, bin_location)
    # --- KHO HÀNG HÓA - THÀNH PHẨM (Bulong, Tán, Lông đền, Bản lề, Khóa, Rivet, Chốt, Thiết bị điện...) ---
    ("HH0001", "Dell Precision 5810 Tower Workstation (GPHI-33)", "Hàng hóa", "HH", "Bộ", -1, 2, "Kho hàng hóa - Thành phẩm", "Kệ D - T1 - Ô 01"),
    ("HH0003", "Dell Precision 5810 Tower Workstation (GPHI-34)", "Hàng hóa", "HH", "Bộ", -9, 2, "Kho hàng hóa - Thành phẩm", "Kệ D - T1 - Ô 01"),
    ("HH0004", "Laptop HP Zbook firefly 15 inch G8", "Hàng hóa", "HH", "Cái", -3, 2, "Kho hàng hóa - Thành phẩm", "Kệ D - T1 - Ô 02"),
    ("HH294", "Biến dòng đo lường 3 pha 200/5A", "Hàng hóa", "HH", "Cái", 1, 5, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 01"),
    ("HH295", "Tán Thép Mạ Kẽm Trắng Cr3+ 10.9 DIN934 M16", "Hàng hóa", "HH", "Cái", 50, 30, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 04"),
    ("HH296", "Bộ giảm chấn bằng cao su có vít giữ BGOMP40250", "Hàng hóa", "HH", "Cái", 48, 20, "Kho hàng hóa - Thành phẩm", "Kệ C - T1 - Ô 02"),
    ("HH298", "Vòng bi NUP2306ECP", "Hàng hóa", "HH", "Cái", 12, 10, "Kho hàng hóa - Thành phẩm", "Kệ C - T1 - Ô 05"),
    ("HH299", "Phớt 10X22X7 HMSA10 RG SKF", "Hàng hóa", "HH", "Cái", 12, 10, "Kho hàng hóa - Thành phẩm", "Kệ C - T1 - Ô 06"),
    ("HH301", "Lục Giác Chìm Col Thép Đen 10.9 DIN7991 M6x8", "Hàng hóa", "HH", "Cái", 50, 100, "Kho hàng hóa - Thành phẩm", "Kệ A - T2 - Ô 02"),
    ("HH302", "Bulong Mạ Kẽm Trắng Cr3+ 8.8 DIN931 M8x50 Ren Lửng", "Hàng hóa", "HH", "Cái", 50, 50, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 05"),
    ("HH304", "Bulong Thép Đen 8.8 DIN934 M16x110", "Hàng hóa", "HH", "Cái", 220, 50, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 06"),
    ("HH307", "Lục Giác Chìm Col Thép Đen 10.9 DIN7991 M12x35", "Hàng hóa", "HH", "Cái", 730, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T2 - Ô 03"),
    ("HH309", "Bulong Pake Col Inox 304 M3x16", "Hàng hóa", "HH", "Cái", 1000, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 01"),
    ("HH311", "Bulong Thép Đen 8.8 DIN933 M8x80", "Hàng hóa", "HH", "Cái", 950, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 04"),
    ("HH325", "Phe Gài Trục Chữ E Inox 420 D5", "Hàng hóa", "HH", "Cái", -50, 50, "Kho hàng hóa - Thành phẩm", "Kệ B - T2 - Ô 05"),
    ("VT0001", "Bạc Dẫn Hướng Đồng - Model VCN326-10-30", "Hàng hóa", "HH", "Cái", 5, 10, "Kho hàng hóa - Thành phẩm", "Kệ C - T1 - Ô 01"),
    ("VT0003", "Bản Lề Bằng Nhôm (36x66mm) HHPSNL5", "Hàng hóa", "HH", "Cái", 8, 10, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 02"),
    ("VT0018", "Bản Lề BL5075", "Hàng hóa", "HH", "Cái", -30, 20, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 03"),
    ("VT0029", "Bản lề HE050-3, Màu Đen", "Hàng hóa", "HH", "Bộ", 150, 30, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 04"),
    ("VT0030", "Bản lề tủ điện HE055-1S", "Hàng hóa", "HH", "Bộ", 313, 50, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 04"),
    ("VT0035", "Bản lề HL055-1", "Hàng hóa", "HH", "Bộ", -187, 30, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 05"),
    ("VT0036", "Bản Lề HL072-2, Inox 304", "Hàng hóa", "HH", "Bộ", 130, 30, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 05"),
    ("VT0066", "Bộ Điều Khiển Lập Trình PLC FX1N-60MR-001", "Hàng hóa", "HH", "Cái", 5, 3, "Kho hàng hóa - Thành phẩm", "Kệ C - T3 - Ô 01"),
    ("VT0093", "Bulong Chân Tăng Chỉnh AF006 (D60-M12x80)", "Hàng hóa", "HH", "Cái", 200, 40, "Kho hàng hóa - Thành phẩm", "Kệ A - T3 - Ô 01"),
    ("VT0120", "Bulong Pake Col Inox 304 M3x8", "Hàng hóa", "HH", "Cái", 2441, 500, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 01"),
    ("VT0123", "Bulong Pake Col Inox 304 M3x10", "Hàng hóa", "HH", "Cái", 2428, 500, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 01"),
    ("VT0126", "Bulong Pake Dù Inox 304 M3x12", "Hàng hóa", "HH", "Cái", 4500, 500, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 02"),
    ("VT0164", "Bulong Pake Dù Inox 304 M6x16", "Hàng hóa", "HH", "Cái", -140, 100, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 02"),
    ("VT0219", "Bulong Cổ Vuông Inox 304 DIN603 M8x40", "Hàng hóa", "HH", "Cái", 870, 100, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 03"),
    ("VT0272", "Bulong Mạ Kẽm Trắng Cr3+ 8.8 DIN931 M20x160, Ren Lửng", "Hàng hóa", "HH", "Cái", -143, 50, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 05"),
    ("VT0352", "Bulong Inox 304 DIN933 M8x16", "Hàng hóa", "HH", "Cái", 889, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 03"),
    ("VT0354", "Bulong Inox 304 DIN933 M8x25", "Hàng hóa", "HH", "Cái", 2320, 300, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 03"),
    ("VT0355", "Bulong Inox 304 DIN933 M8x30", "Hàng hóa", "HH", "Cái", 1118, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 03"),
    ("VT0379", "Bulong Inox 304 DIN933 M12x50", "Hàng hóa", "HH", "Cái", 966, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 04"),
    ("VT0419", "Bulong Mạ Kẽm Trắng Cr3+ 8.8 DIN933 M8x80", "Hàng hóa", "HH", "Cái", -920, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 05"),
    ("VT0437", "Bulong Mạ Kẽm Trắng Cr3+ 8.8 DIN933 M12x50", "Hàng hóa", "HH", "Cái", 638, 150, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 05"),
    ("VT0448", "Bulong Mạ Kẽm Trắng Cr3+ 8.8 DIN933 M16x40", "Hàng hóa", "HH", "Cái", -178, 100, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 06"),
    ("VT0491", "Bulong Thép Đen 8.8 DIN933 M8x25", "Hàng hóa", "HH", "Cái", -1000, 300, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 04"),
    ("VT0507", "Bulong Thép Đen 8.8 DIN933 M12x30", "Hàng hóa", "HH", "Cái", 1119, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 04"),
    ("VT0531", "Bulong Thép Đen 8.8 DIN933 M16x50", "Hàng hóa", "HH", "Cái", 1049, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T1 - Ô 06"),
    ("VT0647", "Chốt Chẻ Inox 304 (Chốt Bi) GB91 D2.5x16mm", "Hàng hóa", "HH", "Cái", 1443, 200, "Kho hàng hóa - Thành phẩm", "Kệ B - T2 - Ô 01"),
    ("VT0695", "Chốt Khóa Bi VCN110-12-40", "Hàng hóa", "HH", "Cái", 113, 30, "Kho hàng hóa - Thành phẩm", "Kệ B - T2 - Ô 02"),
    ("VT0719", "Chốt Xoay Cam M10 VCN 226-ANK M10-5", "Hàng hóa", "HH", "Cái", -108, 30, "Kho hàng hóa - Thành phẩm", "Kệ B - T2 - Ô 03"),
    ("VT0852", "Đinh Tán Đầu Col Nhôm M6x14", "Hàng hóa", "HH", "Cái", 85840, 5000, "Kho hàng hóa - Thành phẩm", "Kệ B - T3 - Ô 01"),
    ("VT0873", "Rivet Đầu Col Inox 304 OD5x20mm", "Hàng hóa", "HH", "Cái", 29827, 2000, "Kho hàng hóa - Thành phẩm", "Kệ B - T3 - Ô 02"),
    ("VT0886", "Rivet Đầu Dù Inox 304 OD5x12mm", "Hàng hóa", "HH", "Cái", -2454, 1000, "Kho hàng hóa - Thành phẩm", "Kệ B - T3 - Ô 02"),
    ("VT0949", "Khoá AB301-3-1.2", "Hàng hóa", "HH", "Bộ", 126, 20, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 06"),
    ("VT0965", "Khóa MS404-1-2", "Hàng hóa", "HH", "Bộ", 251, 30, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 06"),
    ("VT0973", "Khóa MS5093Z-1-3", "Hàng hóa", "HH", "Bộ", -44, 20, "Kho hàng hóa - Thành phẩm", "Kệ C - T2 - Ô 06"),
    ("VT1025", "Lông Đền Nord-Lock Inox 304 M6", "Hàng hóa", "HH", "Cái", -1778, 500, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 01"),
    ("VT1036", "Lông Đền Phẳng Inox 304 DIN125 M6", "Hàng hóa", "HH", "Cái", 24510, 2000, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 01"),
    ("VT1037", "Lông Đền Phẳng Inox 304 DIN125 M8", "Hàng hóa", "HH", "Cái", 11853, 1000, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 01"),
    ("VT1105", "Lông Đền Vênh Inox 304 DIN127 M6", "Hàng hóa", "HH", "Cái", 33220, 2000, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 02"),
    ("VT1142", "Lông Đền Vênh Thép Mạ Kẽm Trắng Cr3+ DIN127 M20", "Hàng hóa", "HH", "Cái", -371, 100, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 02"),
    ("VT1156", "Lục Giác Chìm Mo Inox 304 ISO7380 M6x16", "Hàng hóa", "HH", "Cái", 10139, 1000, "Kho hàng hóa - Thành phẩm", "Kệ A - T2 - Ô 01"),
    ("VT1302", "Lục Giác Chìm Đầu Trụ Thép Đen 12.9 DIN912 M10x50", "Hàng hóa", "HH", "Cái", 7482, 500, "Kho hàng hóa - Thành phẩm", "Kệ A - T2 - Ô 04"),
    ("VT1366", "Lục Giác Chìm Đầu Trụ Thép Mạ Kẽm Trắng Cr3+ 12.9 DIN912 M6x16", "Hàng hóa", "HH", "Cái", -500, 200, "Kho hàng hóa - Thành phẩm", "Kệ A - T2 - Ô 05"),
    ("VT1475", "Lục Giác Chìm Col Thép Mạ Kẽm (mạ vẩy) DIN7991 M10x20", "Hàng hóa", "HH", "Cái", -563, 100, "Kho hàng hóa - Thành phẩm", "Kệ A - T2 - Ô 05"),
    ("VT1614", "Ốc dù xi M4x10", "Hàng hóa", "HH", "Cái", 9300, 1000, "Kho hàng hóa - Thành phẩm", "Kệ A - T3 - Ô 02"),
    ("VT1737", "Tán Cài Inox 304 M6", "Hàng hóa", "HH", "Cái", 13311, 1000, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 03"),
    ("VT1856", "Tán Thép Đen 8.8 DIN934 M8", "Hàng hóa", "HH", "Cái", -1252, 500, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 04"),
    ("VT1889", "Tán Thép Mạ Kẽm Trắng Cr3+ 8.8 DIN934 M6", "Hàng hóa", "HH", "Cái", -1292, 500, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 05"),
    ("VT1891", "Tán Thép Mạ Kẽm Trắng Cr3+ 8.8 DIN934 M10", "Hàng hóa", "HH", "Cái", -1342, 500, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 05"),
    ("VT1895", "Tán Thép Mạ Kẽm Trắng Cr3+ 8.8 DIN934 M16", "Hàng hóa", "HH", "Cái", 3679, 500, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 06"),
    ("VT1948", "Aptomat cài (MCB) BH-D6 1P 16A 6kA C N", "Hàng hóa", "HH", "Cái", -3, 10, "Kho hàng hóa - Thành phẩm", "Kệ C - T3 - Ô 02"),
    ("VT1955", "Cầu Dao Điện BH-D6 1P 10A type C N", "Hàng hóa", "HH", "Cái", 9, 10, "Kho hàng hóa - Thành phẩm", "Kệ C - T3 - Ô 02"),
    ("VT2040", "Vít Tự Khoan Đầu Dù M4.2x13 Inox 410", "Hàng hóa", "HH", "Cái", 10000, 1000, "Kho hàng hóa - Thành phẩm", "Kệ A - T3 - Ô 03"),
    ("VT2621", "Tán Thép Mạ Vảy 8.8 DIN934 M16", "Hàng hóa", "HH", "Cái", -576, 200, "Kho hàng hóa - Thành phẩm", "Kệ B - T1 - Ô 06"),
    ("VT2700", "Rivet Nhôm MS-PRO OD4.8x10 mm (500 Cái)", "Hàng hóa", "HH", "Cái", 5000, 1000, "Kho hàng hóa - Thành phẩm", "Kệ B - T3 - Ô 03"),
    # --- KHO CÔNG CỤ DỤNG CỤ ---
    ("CC001", "APPLE IPHONE 12 PRO 128GB - Than chì (LN) . IMEI: 355103311325578", "Công cụ dụng cụ", "CCDC", "Cái", 1, 1, "Kho Công Cụ Dụng Cụ", "Kệ D - T2 - Ô 01"),
    ("CC005", "Bộ máy tính đồ hoạ: Bộ PC ULTRA 7", "Công cụ dụng cụ", "CCDC", "Bộ", 1, 1, "Kho Công Cụ Dụng Cụ", "Kệ D - T2 - Ô 02"),
    ("CC006", "Bộ Máy Tính : Bộ dell T5820", "Công cụ dụng cụ", "CCDC", "Bộ", 5, 2, "Kho Công Cụ Dụng Cụ", "Kệ D - T2 - Ô 02"),
    ("CC022", "MÀN HÌNH VI TÍNH (LCD) PHILIPS 24E2N1100/74 23.8 INCH/1920x1080/120Hz", "Công cụ dụng cụ", "CCDC", "Cái", 3, 2, "Kho Công Cụ Dụng Cụ", "Kệ D - T2 - Ô 03"),
    ("CC023", "Máy hàn miệng túi, model: FPS-400, công suất 300W", "Công cụ dụng cụ", "CCDC", "Chiếc", 1, 1, "Kho Công Cụ Dụng Cụ", "Kệ D - T2 - Ô 04"),
    ("CC024", "Máy in CANON 2900", "Công cụ dụng cụ", "CCDC", "Cái", 0, 1, "Kho Công Cụ Dụng Cụ", "Kệ D - T2 - Ô 04"),
    ("CC036", "Ổ cứng máy vi tính hiệu WESTERN DIGITAL ULTRASTAR 4TB", "Công cụ dụng cụ", "CCDC", "Cái", 4, 2, "Kho Công Cụ Dụng Cụ", "Kệ D - T2 - Ô 01"),
    # --- KHO VẬT TƯ - DÙNG NỘI BỘ ---
    ("NVL033", "Băng keo 48mm (1.0)", "Nguyên vật liệu", "NVL", "Cuộn", 180, 50, "Kho Vật Tư - Dùng nội bộ", "Kệ D - T3 - Ô 01"),
    ("NVL156", "Giấy in A4", "Nguyên vật liệu", "NVL", "Ram", 22, 15, "Kho Vật Tư - Dùng nội bộ", "Kệ D - T3 - Ô 02"),
    ("NVL158", "Giấy nhiệt - Khổ 50x30mmx25m", "Nguyên vật liệu", "NVL", "Cuộn", 20, 10, "Kho Vật Tư - Dùng nội bộ", "Kệ D - T3 - Ô 02"),
    ("NVL381", "Thùng Carton 10*10*6", "Nguyên vật liệu", "NVL", "Cái", 256, 100, "Kho Vật Tư - Dùng nội bộ", "Kệ D - T3 - Ô 03"),
    ("NVL389", "Thùng Carton 20*15*10", "Nguyên vật liệu", "NVL", "Cái", 300, 100, "Kho Vật Tư - Dùng nội bộ", "Kệ D - T3 - Ô 03"),
    ("NVL391", "Thùng Carton 25*20*10", "Nguyên vật liệu", "NVL", "Cái", 443, 100, "Kho Vật Tư - Dùng nội bộ", "Kệ D - T3 - Ô 04"),
    # --- NVL - KHO HÀNG GỬI GIA CÔNG ---
    ("CC038", "Thẻ nhớ Micro SD NTV 128GB", "Công cụ dụng cụ", "CCDC", "Cái", 2, 2, "NVL- Kho hàng gửi gia công", "Kệ D - T1 - Ô 03"),
    ("VT0074", "Bộ Led 1m2 Điện Quang", "Hàng hóa", "HH", "Bộ", 10, 5, "NVL- Kho hàng gửi gia công", "Kệ D - T1 - Ô 04"),
]

SEED_TRANSACTIONS = [
    # (item_code, tx_type, quantity, tx_date, partner, note)
    ("VT0354", "IN", 2500, "2026-12-02", "NCC Cơ Khí Minh Phát", "Nhập lô hàng định kỳ tháng 12"),
    ("VT0354", "OUT", 180, "2026-12-10", "Xưởng lắp ráp 1", "Xuất lắp khung tủ điện dự án A"),
    ("VT0354", "IN", 500, "2026-12-14", "NCC Cơ Khí Minh Phát", "Nhập bổ sung đơn hàng gấp"),
    ("VT0354", "OUT", 500, "2026-12-16", "Đội thi công B", "Xuất giao công trình"),

    ("VT0030", "IN", 400, "2026-12-01", "NCC Phụ Kiện Tủ Điện", "Nhập tồn đầu tháng"),
    ("VT0030", "OUT", 87, "2026-12-12", "Xưởng cơ khí", "Xuất lắp 43 cánh tủ"),

    ("VT0035", "IN", 100, "2026-11-20", "NCC Phụ Kiện Tủ Điện", "Nhập đợt 1"),
    ("VT0035", "OUT", 287, "2026-12-11", "Xưởng lắp ráp 2", "Xuất dự án lớn - đang âm kho cần bù"),

    ("VT0419", "IN", 300, "2026-11-28", "NCC Bulong Việt", "Nhập kho thành phẩm"),
    ("VT0419", "OUT", 1220, "2026-12-15", "Xưởng sản xuất", "Xuất vượt tồn sổ sách, cần kiểm kê & đặt gấp"),

    ("VT0491", "IN", 500, "2026-12-03", "NCC Thép Đen Sài Gòn", "Nhập bổ sung M8x25"),
    ("VT0491", "OUT", 1500, "2026-12-16", "Dây chuyền lắp ráp", "Xuất hàng loạt - thiếu 1,000 cái"),

    ("VT1856", "OUT", 1252, "2026-12-14", "Xưởng cơ khí", "Xuất tán M8 lắp kèm bulong - cần nhập bù"),

    ("VT0852", "IN", 90000, "2026-12-05", "NCC Nhôm Đông Á", "Nhập nguyên thùng đinh tán"),
    ("VT0852", "OUT", 4160, "2026-12-16", "Tổ tán vỏ máy", "Xuất dùng tuần 3"),

    ("VT1036", "IN", 25000, "2026-12-04", "NCC Inox 304", "Nhập lông đền M6"),
    ("VT1036", "OUT", 490, "2026-12-15", "Xưởng lắp ráp 1", "Xuất dùng nội bộ"),

    ("NVL033", "IN", 200, "2026-12-08", "VPP Thiên Long", "Nhập băng keo đóng gói"),
    ("NVL033", "OUT", 20, "2026-12-17", "Tổ đóng gói", "Xuất đóng hàng gửi tỉnh"),

    ("CC006", "IN", 6, "2026-11-15", "Dell Việt Nam", "Nhập máy trạm cho phòng kỹ thuật"),
    ("CC006", "OUT", 1, "2026-12-09", "Phòng thiết kế", "Bàn giao cho nhân viên mới"),
]
