# POS Offline v2

Mã nguồn thay thế độc lập cho phần mềm quản lý bán hàng offline. Ứng dụng sử dụng Electron + React + Express + SQLite, chỉ lắng nghe tại `127.0.0.1` và không cần Internet khi vận hành.

## Chức năng đã triển khai

- Thiết lập lần đầu, đăng nhập, phiên làm việc, đổi mật khẩu, người dùng, vai trò và quyền backend.
- Danh mục, đơn vị tính, sản phẩm, nhiều mã vạch; thêm, sửa, xóa khi chưa dùng hoặc ngừng hoạt động khi đã phát sinh.
- Khách hàng, nhà cung cấp và số dư công nợ suy từ sổ cái.
- Bán hàng POS, quét mã, giữ đơn nháp, thanh toán tiền mặt/chuyển khoản/thẻ, bán nợ và in hóa đơn.
- Phiếu nhập nháp/hoàn tất/hủy; phân bổ chiết khấu và giá vốn bình quân theo giá nhập ròng.
- Hóa đơn bán, phiếu nhập, trả hàng bán, trả hàng nhà cung cấp và bút toán đảo.
- Tồn hiện tại, thẻ kho, cảnh báo tồn thấp, phiếu kiểm kho và điều chỉnh qua sổ kho.
- Thu nợ, trả nợ, sổ quỹ, tài khoản tiền, thu/chi thủ công, mở và đóng ca.
- Dashboard, báo cáo bán/nhập/tồn/công nợ/quỹ.
- Sao lưu, kiểm tra integrity và khôi phục SQLite có bản dự phòng trước khi thay dữ liệu.
- Electron sandbox, CSP, API validation, phân quyền backend, audit log và idempotency cho hoàn tất chứng từ.

## Chạy trên máy phát triển

Yêu cầu Node.js 22 trở lên.

```bash
npm ci
npm run verify
npm run dev
```

Mở `http://127.0.0.1:3000`. Lần đầu, ứng dụng yêu cầu tự tạo tài khoản quản trị; không có mật khẩu mặc định.

Chạy dạng desktop sau khi build:

```bash
npm run desktop
```

## Tạo bộ cài Windows

Thực hiện trực tiếp trên Windows 10/11 x64 để mô-đun SQLite native được biên dịch đúng cho Electron:

```powershell
npm ci
npm run verify
npm run dist:win
```

Kết quả nằm trong thư mục `release`. Nếu máy không có prebuilt binary phù hợp, cài Visual Studio Build Tools với workload “Desktop development with C++”, rồi chạy lại `npm ci` và `npm run dist:win`.

## Dữ liệu và thay thế bản cũ

- Bản mới dùng cơ sở dữ liệu `pos-v2.sqlite`; không trỏ thẳng ứng dụng vào DB của bản cũ.
- Khi chạy Electron, DB nằm trong thư mục `userData` của ứng dụng. Khi chạy web/dev, DB mặc định nằm tại `data/pos-v2.sqlite`.
- Bản cũ và dữ liệu cũ nên được giữ nguyên cho đến khi nghiệm thu bản mới.
- Nếu cửa hàng đã có dữ liệu thật ở bản cũ, cần lập bước chuyển đổi riêng sau khi đối chiếu schema và tạo backup. Không sao chép/đổi tên DB cũ thành `pos-v2.sqlite`.

## Quy tắc nghiệp vụ quan trọng

- Chứng từ nháp được sửa hoặc xóa. Chứng từ hoàn tất không sửa/xóa trực tiếp; chỉ hủy bằng bút toán đảo khi điều kiện cho phép.
- Tồn kho chỉ thay đổi qua `stock_movements`; không sửa trực tiếp số tồn trên sản phẩm.
- Công nợ và số dư tiền được suy từ ledger, không cho ghi số dư âm trái nghiệp vụ.
- Tiền lưu bằng số nguyên đồng Việt Nam. Chiết khấu toàn chứng từ được phân bổ tới dòng và bảo toàn tổng tiền.
- Nhấp lặp khi hoàn tất chứng từ được bảo vệ bằng idempotency key.

## Kiểm thử

```bash
npm run typecheck
npm test
npm run build
```

Test hiện có kiểm tra setup/login, JSON API 404, phân quyền trực tiếp, phân bổ chiết khấu, giá vốn nhập ròng, trả hàng theo doanh thu ròng, chống công nợ âm, idempotency, hủy/đảo, kiểm kho và backup/restore.

## Trước khi đưa vào cửa hàng

Đọc `RELEASE_CHECKLIST.md`. Bắt buộc thử bộ cài trên đúng máy Windows mục tiêu, máy in thật và máy quét thật; tạo backup sau khi nhập dữ liệu mẫu và thử khôi phục trên một máy thử.
