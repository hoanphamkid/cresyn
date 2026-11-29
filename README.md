# Cresyn Work

Ứng dụng cá nhân để xem bảng công và ước tính tiền lương. Giao diện tiếng Việt hỗ trợ iPhone, chế độ sáng và tối. Dữ liệu được tách theo tài khoản và mã nhân viên. Đây là ứng dụng độc lập với hệ thống HRM Cresyn.

## Chạy local

Yêu cầu Node.js 22 và npm. Từ thư mục dự án, chạy:

```sh
npm ci
npm run dev:local
```

Mở `http://127.0.0.1:5173`. Lần đầu, chế độ local tải MongoDB và tạo một replica set một nút. Dữ liệu và khóa ký được lưu trong `.local/`. Chế độ này chạy trên loopback và luôn tắt đồng bộ trực tiếp.

Trong terminal thứ hai, chỉ người quản trị đã đối chiếu mã nhân viên với chủ tài khoản mới cấp mã mời:

```sh
npm run invite -- MA_NHAN_VIEN email@example.com
```

Mã mời hết hạn sau 24 giờ và gắn với email, mã nhân viên đã nhập. Gửi mã qua kênh riêng cho người được mời. Trên màn hình đăng nhập, chọn **Tôi có mã mời** và tạo mật khẩu riêng cho Cresyn Work. Vào **Cá nhân → Nhập dữ liệu JSON** và chọn tệp chấm công đúng mã nhân viên. Nếu có tệp đi kèm tác vụ này, đường dẫn local là `private-data/cresyn-attendance.json`.

Sau khi tạo tài khoản, đăng nhập bằng mã nhân viên hoặc email cùng mật khẩu Cresyn Work. **Ghi nhớ đăng nhập** duy trì phiên đăng nhập tối đa 7 ngày trên thiết bị đó.

Mỗi lần nhập xác thực toàn bộ tệp trước khi ghi. Bản ghi trùng hoàn toàn trong tệp được gộp. Hai bản ghi khác nhau cho cùng một ngày trong cùng một tệp sẽ báo lỗi. Nhập lại một ngày đã có sẽ cập nhật bản ghi của ngày đó.

## Tra mã nhân viên

Trong **Bảng công → Tra mã nhân viên**, tìm theo tên (có dấu hoặc không dấu) hoặc mã. Chọn nhân viên để xem lịch, danh sách và chi tiết ngày. Chọn **Bảng công của tôi** để quay lại. Danh sách chỉ gồm tài khoản của bạn và các nhân viên đã được cấp quyền xem. Quyền này chỉ áp dụng cho bảng công đã lưu trong Cresyn Work.

Sau khi hai tài khoản đã đăng ký, người quản trị có quyền truy cập MongoDB có thể cấp hoặc thu hồi quyền xem theo từng nhân viên:

```sh
npm run attendance-access -- grant email-nguoi-xem@example.com MA_NHAN_VIEN --local
npm run attendance-access -- revoke email-nguoi-xem@example.com MA_NHAN_VIEN --local
```

Khi dùng `--local`, giữ `npm run dev:local` chạy trong terminal riêng. Với Atlas, dùng lệnh tương tự, bỏ `--local` và cấu hình `MONGODB_URI` trỏ tới database của ứng dụng. Nhân viên được chọn cần có bản ghi đã nhập hoặc đồng bộ thì lịch mới có dữ liệu.

## MongoDB Atlas

1. Tạo cluster Atlas và database user có quyền `readWrite` trên database `cresyn_work`. Cấu hình danh sách IP theo môi trường kết nối và chính sách của tổ chức. [Hướng dẫn kết nối Atlas](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/)
2. Sao chép `.env.example` thành `.env`. Đặt `MONGODB_URI` thành URI của cluster, có tên database `cresyn_work`. Tạo `AUTH_SECRET` bằng `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` và lưu giá trị trong `.env` hoặc trình quản lý bí mật.
3. Chạy `npm run dev`. Tạo mã mời từ môi trường có cùng `AUTH_SECRET` với website. Khởi động lần đầu sẽ tạo collections và indexes. MongoDB cần hỗ trợ transaction, như Atlas hoặc replica set local.

## Triển khai trên Vercel

1. Nhập kho mã vào Vercel dưới dạng dự án **Vite**, dùng thư mục gốc của dự án và Node.js 22. Serverless Function trong `api/dispatch.ts` phục vụ API. [Vite trên Vercel](https://vercel.com/docs/frameworks/frontend/vite)
2. Thêm `MONGODB_URI`, `AUTH_SECRET` và `CRESYN_LIVE_SYNC_ENABLED=false` vào Production Environment Variables. Giữ tệp dữ liệu, cấu hình local và khóa bí mật ở ngoài kho mã. `.vercelignore` loại tệp chấm công local khỏi upload bằng CLI.
3. Deploy. Mở địa chỉ `*.vercel.app` và kiểm tra luồng đăng ký bằng mã mời, nhập tệp và truy cập thẳng `/bang-cong`. Ứng dụng kiểm tra origin cùng tên miền với request. Nếu dùng `APP_ORIGIN`, đặt giá trị thành origin HTTPS chính xác, không có dấu `/` ở cuối. Cấu hình độc lập cho Preview nếu cần dùng tên miền Preview.
4. Trên iPhone, mở URL HTTPS trong Safari và chọn **Chia sẻ → Thêm vào MH chính**. Service worker phục vụ màn hình mất Internet và để dữ liệu cá nhân đi qua API xác thực.

## Nguồn dữ liệu và trạng thái

- **Import Mode** đọc mảng JSON. Mỗi bản ghi có `employeeId`, `fullName`, `date`, `weekday`, `shiftCode`, `checkIn`, `checkOut`. Ngày dùng `YYYY-MM-DD`, giờ dùng `HH:mm:ss`, trường thiếu dùng `null`.
- **Cache Mode** đọc MongoDB theo tài khoản và mã nhân viên. Unique index `(userId, employeeId, date)` và upsert giữ một bản ghi cho mỗi ngày. Giờ nhập JSON và giờ đồng bộ thành công được lưu riêng.
- **Live Mode** dùng `CresynAttendanceProvider`, mặc định tắt. `CRESYN_BASE_URL` và `CRESYN_ATTENDANCE_PATH` ghi nhận hệ thống cũ. API của dự án chỉ kết nối qua cổng HTTPS được công ty cấp quyền, lấy địa chỉ và token từ biến môi trường phía server.

### Hợp đồng cho cổng HTTPS được cấp quyền

Đặt `CRESYN_APPROVED_URL` thành URL HTTPS của cổng đọc dữ liệu do công ty cung cấp và `CRESYN_APPROVED_TOKEN` thành token dành riêng cho cổng đó. Cổng nhận `GET` kèm `employeeId`, `from`, `to` và `Authorization: Bearer …`. Cổng chịu trách nhiệm kiểm tra quyền truy cập của token đối với mã nhân viên, xử lý xác thực Cresyn và trả đầy đủ bản ghi trong khoảng yêu cầu. Phản hồi hỗ trợ mảng JSON hoặc HTML/DevExpress với bảng được quy định trong `server/parsers/devexpress.ts`. Không gửi thông tin đăng nhập Cresyn qua trình duyệt hoặc Vercel.

Sau khi xác nhận cổng và quyền truy cập, bật `CRESYN_LIVE_SYNC_ENABLED`. Ứng dụng hỗ trợ đồng bộ khi mở và khi bấm **Đồng bộ ngay**, theo khoảng tối thiểu trong `CRESYN_SYNC_INTERVAL_MINUTES` (mặc định 60 phút, tối thiểu 15 phút). Mỗi lần lấy dữ liệu yêu cầu tháng hiện tại và tối đa hai tháng trước đó để cập nhật bản ghi đã sửa. Mỗi request có timeout 2,5 giây, tối đa ba lần thử với khoảng chờ tăng dần cho lỗi mạng, timeout và lỗi 5xx. Phản hồi rỗng, sai định dạng hoặc chứa dữ liệu ngoài phạm vi được xem là đồng bộ thất bại. Dữ liệu đã lưu và thời gian thành công gần nhất được giữ lại.

Nếu công ty cho phép chạy định kỳ, đặt `CRON_SECRET` và thêm lịch theo gói Vercel. Ví dụ, lịch dưới đây chạy mỗi ngày lúc 00:20 giờ Việt Nam. Mỗi lần chạy xử lý tối đa một tài khoản đến hạn. Điều chỉnh tần suất theo quyền được cấp và số tài khoản cần xử lý. [Cron Jobs trên Vercel](https://vercel.com/docs/cron-jobs)

```json
"crons": [{ "path": "/api/cron/sync", "schedule": "20 17 * * *" }]
```

## Cách hiển thị và ước tính

- Ngày có chấm công có ít nhất một giờ vào hoặc giờ ra. Một bản ghi thiếu một hoặc cả hai mốc có thể xuất hiện trong chỉ số thiếu dữ liệu. Ngày không có bản ghi hiện màu xám.
- Ca `8H_THAYDOI` là ca ngày. Ca `20H_THAYDOI` là ca đêm. Nếu giờ ra của ca đêm nhỏ hơn giờ vào thì giờ ra thuộc ngày hôm sau. Ngày và giờ hiển thị theo `Asia/Ho_Chi_Minh`.
- Lương dự kiến cộng mức tiền của ca ngày và ca đêm có đủ mốc giờ hợp lệ, tiền cộng thêm Chủ nhật, tăng ca theo ngưỡng cá nhân, phụ cấp và thưởng, sau đó trừ khấu trừ. Mức Chủ nhật áp dụng theo ngày ghi trên bản ghi. Tăng ca tính sau khi trừ thời gian nghỉ. Ngưỡng 0 tắt phần tăng ca. Bảng lương chính thức được quản lý riêng bởi Cresyn.
- Khi có đơn giá trong **Tiền lương → Cách tính lương → Đơn giá theo loại ca**, lương tháng cộng tiền các ca tính được trong bảng công, kể cả mốc nhập tay, rồi áp dụng phụ cấp, thưởng và khấu trừ. Mức Chủ nhật là giá trọn ca. Mục chi tiết ngày, Trang chủ và Thống kê dùng cùng đơn giá.
- **Lương theo tuần** lưu danh sách ngày riêng cho từng tuần trong tháng, không giới hạn 3 hoặc 7 ngày. Bấm bút → chọn ngày trên lịch → **Xác nhận ngày**; 9 ngày đã chọn sẽ nằm trong cùng một tuần. Có thể lưu tuần rỗng và bấm **Thêm tuần** để tạo tuần tiếp theo. Các ngày của tuần trước bị khóa. Ngày chuyển vào tuần hiện tại được gỡ khỏi tuần sau để không tính trùng; trạng thái thanh toán vẫn gắn với đúng tuần. Các nhóm cũ được giữ khi đọc, lần chỉnh sửa tiếp theo chuyển sang cách lưu mới.
- Tuần trống luôn có thẻ và nút bút để chọn lại ngày. Số tuần hiển thị nối tiếp qua tháng/năm theo các tuần đã lưu (kể cả tuần trống); tháng có chấm công chưa thiết lập được tính là một tuần. Ví dụ tháng 10 có Tuần 1–2 thì tháng 11 bắt đầu từ Tuần 3. Thêm tuần ở tháng trước sẽ cập nhật số thứ tự của tháng sau; ngày và trạng thái thanh toán vẫn gắn với đúng tuần đã lưu. Tháng trước ngày bắt đầu tính lương không có tuần.
- **Bảng công → Chi tiết ngày** dùng các đơn giá theo loại ca để ước tính riêng cho ngày được chọn. Ca thường cần ít nhất 8 giờ 40 phút sau khi trừ thời gian nghỉ, trong đó từ 12 giờ giữa hai mốc trở lên được xếp ca dài. Ca bắt đầu vào Chủ nhật dùng đơn giá Chủ nhật khi còn ít nhất 11 giờ sau khi trừ thời gian nghỉ.
- Trong chi tiết ngày của mình, chọn **Nhập tay** để bổ sung mã ca hoặc mốc giờ còn thiếu. Có thể sửa hoặc xóa các giá trị nhập tay bằng cách để trống ô tương ứng khi lưu. Dữ liệu Cresyn được ưu tiên khi có cùng một mục. Tệp xuất dữ liệu lưu các mục nhập tay trong `manualAttendance`.
- **Xóa dữ liệu** xóa bảng công, tên đã nhập, cài đặt và lịch sử của tài khoản, đồng thời tạm dừng tự động đồng bộ cho tài khoản đó. Tài khoản và mã nhân viên vẫn dùng để đăng nhập. Đồng bộ thủ công có thể bật lại đồng bộ tự động khi Live Mode đã được cấu hình.

## Kiểm tra

```sh
npm run typecheck
npm test
npx playwright install webkit
npm run test:browser
npm run build
```

Vitest chạy parser và API trên một MongoDB replica set tạm. Playwright kiểm tra trên WebKit với cấu hình iPhone 13. Mặc định bài kiểm tra dùng bản ghi thử nghiệm bên trong thư mục `tests/`. Đặt `CRESYN_TEST_IMPORT_PATH` thành đường dẫn tệp thật nếu muốn kiểm tra luồng nhập bằng tệp riêng. Dữ liệu kiểm tra chỉ tồn tại trong database tạm của lần chạy và trình duyệt kiểm tra tắt lưu ảnh, trace.
