# 🛡️ HƯỚNG DẪN BAN QUẢN TRỊ THIÊN THƯ MÔN
*Dành cho **Đương Gia** và **Đường / Phó Đường Chủ**. Đọc kèm bản hướng dẫn thành viên (các lệnh chung ai cũng dùng được).*

---

## 1️⃣ QUYỀN CỦA TỪNG VAI TRÒ (theo cấu hình hiện tại)

**Đương Gia** có quyền Quản lý Server, Quản lý Tin nhắn, Quản lý Role, Quản lý Kênh. Dùng được **mọi lệnh quản trị** bên dưới.

**Đường / Phó Đường Chủ** có quyền Quản lý Role, Quản lý Kênh, Tag @everyone. **Không có** quyền Quản lý Server và Quản lý Tin nhắn, nên:
• ✅ Dùng được: duyệt đơn gia nhập, `/diemdanh`, `/thongkevang ghichu`, `/tao-role-vote`, và mọi lệnh chung.
• ❌ **Không hiện / không chạy được:** `/chienbao`, `/taotran`, `/themvideo`, `/panelgianhap`, `/nhacdiemdanh`, `/xoa`. Các việc này nhờ **Đương Gia** hoặc **Trí Giả Cơ**.

**Trí Giả Cơ** là Administrator, làm được tất cả, kể cả `/sync-history`.

### Kênh của ban quản trị
• **┃duyệt-gia-nhập** — Đương Gia ✅, Đường/Phó Đường Chủ ✅ (nơi duyệt đơn)
• **┃cổ-đông** (cùng role Cổ đông), **tới-công-chuyện**, **📜・soái-đài-mật-lệnh** — Đương Gia ✅, Đường/Phó Đường Chủ ✅
• **┃thông-báo-bang-chiến** — Đương Gia và Đường/Phó Đường Chủ **được đăng**; Bang Chúng chỉ xem
• **📢・Soái Đài** (voice) — chỉ **Đương Gia** vào được
• **┃setting-bot**, **cơ-mật** — Đương Gia và Đường/Phó Đường Chủ **không xem được**
• Các **Đường** (Kiến Tạo, An Vân, Tu Sơn, Ly Hàn, Hư Mây) và **Thiên Thư IDOL** — chỉ người được cấp quyền riêng mới vào, Đương Gia và Đường/Phó Đường Chủ **không tự động vào được**

---

## 2️⃣ NGƯỜI MỚI VÀO BANG

Luồng: người mới qua form quy định → chọn Gia nhập/Du học sinh → chọn phái → nộp đơn ở **#chọn-phái** → đơn hiện ở **┃duyệt-gia-nhập**.

**Duyệt đơn** (Đương Gia, Đường/Phó Đường Chủ, Trí Giả Cơ đều bấm được):
• Thẻ đơn có: người nộp, tên nhân vật, **phái chính**, **các phái đã chọn**, giờ online & nghe call, giới thiệu.
• **✅ Duyệt:** bot gán **Bang Chúng**, gỡ **Du học sinh** (nếu có), nhắn riêng người nộp.
• **❌ Từ chối:** hiện ô nhập **lý do** (không bắt buộc), lý do gửi cho người nộp. Họ nộp lại được.
• Hai người bấm cùng lúc: chỉ một người có hiệu lực, thẻ tự cập nhật.
• Đơn **không có nút Duyệt** hay báo lỗi gán role: kiểm tra role của bot có nằm trên Bang Chúng không.

**Du học sinh** tự nhận role khi vào, không cần duyệt.
**Bảng nộp đơn** ở #chọn-phái đã được đăng sẵn. Đăng lại bằng `/panelgianhap` ở kênh cần đặt (**Đương Gia**).
**Tin chào mừng** chung do bot gửi ở **╭chào-mừng** khi người mới qua form quy định.
**Tạo bảng nhận role bằng reaction:** `/tao-role-vote` (cần Quản lý Role), nhập mỗi lựa chọn một dòng `emoji:tên role`.

---

## 3️⃣ ĐIỂM DANH BANG CHIẾN

1. **Tạo sự kiện:** `/diemdanh ten:[Bang Chiến 21/11] ngay:[21 November 2026] gio:[20:00] kenh:[…]`
   Đặt **kenh = #điểm-danh-bang-chiến** (với scrim thì **#điểm-danh-scrim**). Bot đăng bảng có nút cho thành viên.
   ⚠️ Bot chỉ **nhắc DM** theo sự kiện đang mở ở **#điểm-danh-bang-chiến**.
2. **Nhắc DM** — `/nhacdiemdanh` *(Đương Gia)*, chọn một loại:
   • 📢 nhắc người **chưa điểm danh**
   • ⚖️ nhắc người vote **chưa chắc chắn** chốt phiếu
   • ⏰ nhắc **vào game** (người đã vote có mặt / dự bị)
   Bot gửi DM cho thành viên có role Bang Chúng. Kết quả báo vào **#setting-bot** (Đương Gia hiện **không xem được** kênh này).
3. **Xem danh sách:** `/danhsach` (có thể kèm `message_id`) · ghi chú: `/ghichu`.
4. **Xem vị trí từng người:** `/xemvitri thanhvien:@… congkhai:true`.
5. **Đóng sự kiện:** `/xoa message_id:[…]` *(cần Quản lý Tin nhắn: Đương Gia)*.

### 📊 Thống kê vắng
• `/thongkevang thang` — chi tiết số lần vắng trong tháng (đánh dấu ⚠️ vắng 3 buổi, 🚨 vắng từ 4 buổi trở lên)
• `/thongkevang tongquan sothang:6` — so sánh các tháng
• `/thongkevang ghichu thanhvien:@… noidung:[…]` — **ghi chú của Đương Gia / Đường Chủ** cho người vắng nhiều (nhập `xoa` để xoá)
Mặc định kết quả chỉ mình bạn thấy; thêm `congkhai:true` để đăng công khai.

---

## 4️⃣ SAU TRẬN: CHIẾN BÁO, BÀI ĐĂNG, VIDEO *(Đương Gia)*

### 📜 Chiến Báo — `/chienbao`
• `anh1` (ảnh bảng tổng kết, bắt buộc), `anh2` (trận 2 nếu có), `ngay` (ví dụ `21/11`), `ghichu` (bối cảnh, ví dụ tên trận đặc biệt).
• Ảnh PNG/JPG/WEBP tối đa 8MB. Sử Quan đọc ảnh, viết bài, mất khoảng **30–60 giây**.
• Bài đăng thành một **bài viết mới ở diễn đàn #thiên-thư-báo**, tiêu đề dạng `🔥 [CHIẾN BÁO 21/11] THIÊN THƯ MÔN vs … 🔥`, kèm ảnh gốc theo thứ tự gửi.
• **Luôn đọc lại** số liệu và tên người trước khi để nguyên (AI đôi khi nhầm tên khi chữ trong ảnh bị mờ). Mỗi lần chỉ chạy một bài.

### 🏟️ Bài đăng trận — `/taotran`
• `ngay` (DD/MM/YYYY), `loai` (**BANG CHIẾN** hoặc **SCRIM**), `doi2` (đối thủ, bắt buộc), `doi1` (bỏ trống = THIÊN THƯ MÔN).
• Tạo bài ở diễn đàn **#thần-thức📽️┃pov** với tiêu đề `21/11/2026 BANG CHIẾN THIÊN THƯ MÔN VS Thiên Tuyết`, tự gắn tag đúng loại trận.

### 🎬 Thêm video — `/themvideo`
• `baidang` (chọn từ danh sách bài của kênh POV, gõ chữ để lọc), `link` (chỉ nhận link **YouTube**), `ghichu` (tuỳ chọn).
• Bot gửi link vào đúng bài đăng. Bài đang bị khoá thì không gửi được.

**Thứ tự gợi ý sau mỗi trận:** `/taotran` → `/chienbao` → `/themvideo` khi có link.

---

## 5️⃣ TICKET KHÁM ACC

• Thẻ ticket do thành viên tạo hiện ở **#y-quán**. `/xemticket` cho biết ticket nào **chưa có người nhận** và ai đang khám (lọc theo trạng thái, `nguoinhan`, phái, hướng).
• **Bỏ nhận / Khám xong:** người khám, người tạo ticket hoặc **Đương Gia**.
• **Hủy ticket:** người tạo hoặc **Đương Gia**.
• Nên nhắc anh em rảnh nhận các ticket tồn đọng trong `/xemticket trangthai:Chưa có người nhận`.

---

## 6️⃣ QUẢN LÝ NHANH CÁC GAME

• Điều khiển / dừng game (`/thongminh-dung`, sòng Bầu Cua, nút Đầu hàng của Vua Tiếng Việt): **người mở trận (chủ sòng)** hoặc người có Quản lý Tin nhắn (**Đương Gia**).
• Mỗi kênh chỉ chạy **một** game nối chữ (Nối Từ hoặc Vua Tiếng Việt). `/noitu-stop` để kết thúc.

---

## 7️⃣ VIỆC KỸ THUẬT (người vận hành bot / Trí Giả Cơ)

• **Cập nhật bot:** trên máy chủ chạy bot: `git pull`, `npm install`, khởi động lại. Có lệnh mới thì chạy `npm run deploy`.
• **Onboarding và form quy định:** `node scripts/setup-onboarding.js` (xem), `--enable` / `--disable` để bật / tắt.
• **Khoá quyền xem kênh theo role:** `node scripts/lock-channels.js` (chạy thử), `--apply`, và `--rollback <file>` để khôi phục từ bản sao lưu.
• **Đồng bộ lịch sử chat cũ:** `/sync-history` (chỉ Administrator).

---

## ⚠️ LƯU Ý
• `/diemdanh` hiện **không kiểm tra quyền**: ai gõ được lệnh cũng tạo được sự kiện. Nhắc anh em không tự tạo.
• Phó Đường Chủ muốn dùng `/chienbao`, `/taotran`, `/themvideo`, `/panelgianhap`, `/nhacdiemdanh` thì cần Đương Gia chỉnh quyền (hoặc nhờ Đương Gia làm).

*Thiên Thư Môn mãi đỉnh! 🚀*
