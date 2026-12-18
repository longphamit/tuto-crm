# WMS Enterprise — Hệ thống Quản lý Kho & Đơn hàng (Tuto CRM)

Ứng dụng web quản lý kho hàng, đơn bán, đơn mua và báo cáo điều hành viết bằng **Python 3** (stdlib) + **SQLite** + **HTML/CSS/JS thuần**.

## Tính năng chính
- **Tổng quan (Dashboard)**: Báo cáo hiện trạng (Bán hàng, Mua hàng & Nhà cung cấp, Kho hàng & Sức chứa) theo kỳ linh hoạt (`Hôm nay`, `Tuần này`, `Tuần trước`, `Tháng này`, `Tháng trước`, chọn tháng trên lịch) và Báo cáo so sánh 12 tháng (biểu đồ Nhập/Xuất, Đơn bán/Đơn mua, kẹt đơn, trễ hạn, tỷ trọng, in A4).
- **Tra cứu & Tồn kho**: Tìm kiếm tức thì không dấu, lọc tồn kho, nhập Excel (`.xlsx`), xuất CSV, thiết lập mức cảnh báo sắp hết.
- **Đơn bán**: Theo dõi 5 giai đoạn giao vận (`Chờ xuất kho → Đã giao shipper → Đang vận chuyển → Đã giao tới người nhận → Hoàn thành`), mốc ngày tạo / dự kiến xuất / dự kiến nhận, cảnh báo đơn trễ hạn & đơn bị kẹt.
- **Đơn mua**: Lập đơn mua, đối soát tồn kho khả dụng chống mua dư/trùng, hiển thị số đơn bán đang cần từng sản phẩm (bấm để xem ngay danh sách đơn bán).
- **Phiếu xuất kho & Phiếu nhập kho**: Lộ trình lấy hàng tối ưu theo `Kho → Kệ → Tầng → Ô`, in phiếu xuất/nhập kho.
- **Xếp hàng vào ô & Sơ đồ Kệ / Ô**: Sơ đồ 12 kệ (`A1–E3`, 799 ô) trực quan 2D, gán ô trống nhanh và in phiếu xếp hàng A4.
- **Sổ Nhập / Xuất**: Nhật ký toàn bộ giao dịch kho.

## Cách chạy
```bash
python server.py
```
Sau đó mở trình duyệt tại `http://127.0.0.1:8765` (hoặc chạy trực tiếp file `CHAY_WEB_KHO.bat` trên Windows).
