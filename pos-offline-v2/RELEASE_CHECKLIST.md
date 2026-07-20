# Checklist phát hành

## Tự động

- [x] `npm ci` chạy từ lockfile.
- [x] TypeScript strict typecheck đạt.
- [x] 11 kiểm thử nghiệp vụ/API đạt.
- [x] Vite renderer build đạt.
- [x] Express server bundle đạt.
- [x] Electron main/preload bundle đạt.
- [x] Không còn TODO, placeholder, online font hoặc server `0.0.0.0` trong source.

## Bắt buộc thực hiện trên Windows mục tiêu

- [ ] `npm run dist:win` tạo NSIS và portable.
- [ ] Cài mới, thiết lập quản trị và khởi động lại ứng dụng.
- [ ] Kiểm tra DB được tạo trong `userData`, không phải thư mục cài đặt.
- [ ] Quét mã vạch bằng thiết bị thật.
- [ ] In thử, in hóa đơn 58/80 mm bằng máy thật.
- [ ] Tạo đơn bán, nhập, trả hàng, thu/trả nợ, kiểm kho và đóng ca.
- [ ] Tạo backup; khôi phục backup trên bản cài thử.
- [ ] Ngắt Internet và xác nhận toàn bộ luồng cốt lõi vẫn hoạt động.
- [ ] Kiểm tra Windows Defender và quyền ghi thư mục dữ liệu.

## Dữ liệu cũ

- [ ] Sao lưu bản cũ trước chuyển đổi.
- [ ] Không dùng trực tiếp DB bản cũ cho bản v2.
- [ ] Nếu có dữ liệu thật, viết và nghiệm thu bộ chuyển đổi theo một bản sao DB.
- [ ] Đối chiếu tồn kho, công nợ và quỹ trước/sau chuyển đổi.

Chỉ phát hành khi tất cả mục Windows và thiết bị thật được đánh dấu hoàn tất.
