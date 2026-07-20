# Giới hạn đã biết

- Môi trường tạo mã nguồn là Linux nên không thể cross-compile `better-sqlite3` cho Windows. Mã web/server/Electron đã build thành công, nhưng bộ cài Windows phải được tạo và thử trực tiếp trên Windows.
- Máy in hóa đơn và máy quét vật lý chưa thể được kiểm chứng trong môi trường hiện tại. Máy quét dạng bàn phím đã được hỗ trợ ở ô tìm/quét POS.
- Bản v2 dùng schema mới an toàn và không tự động nhập DB bản cũ. Dữ liệu thật của bản cũ cần bộ chuyển đổi riêng sau khi nhận một bản sao để đối chiếu.
- Báo cáo hiện cung cấp bảng dữ liệu; biểu đồ nâng cao, xuất Excel hàng loạt và backup theo lịch là tính năng mở rộng, không ảnh hưởng sổ cái cốt lõi.
- Mỗi cửa hàng hiện dùng một máy/DB local. Chưa có đồng bộ nhiều máy hoặc cloud, đúng với phạm vi offline.
