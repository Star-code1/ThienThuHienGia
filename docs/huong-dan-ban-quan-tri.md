# 🛡️ HƯỚNG DẪN BAN QUẢN TRỊ
*Đương Gia, Đường / Phó Đường Chủ, Trí Giả Cơ.*

### 🔑 Quyền
Bot nhận diện đúng 3 role này (không dựa quyền Discord) cho: `/diemdanh` `/xoa` `/nhacdiemdanh` `/chienbao` `/taotran` `/themvideo` `/panelgianhap`, duyệt đơn gia nhập, xử lý mọi ticket, `/thongkevang ghichu`. Người ngoài bị từ chối.
Ngoại lệ: `/tao-role-vote` cần Quản lý Role · dừng game người khác cần Quản lý Tin nhắn (Đương Gia, Trí Giả Cơ) · `/sync-history` chỉ Administrator.
Kênh ban quản trị: duyệt-gia-nhập, cổ-đông, tới-công-chuyện, soái-đài-mật-lệnh. Voice Soái Đài chỉ Đương Gia.

### 🆕 Người mới
Form quy định → chọn Gia nhập / Du học sinh → chọn phái → nộp đơn ở #chọn-phái → đơn hiện ở **#duyệt-gia-nhập**.
• **✅ Duyệt:** gán Bang Chúng, gỡ Du học sinh, nhắn riêng người nộp.
• **❌ Từ chối:** nhập lý do (gửi cho người nộp). Họ nộp lại được.
• Du học sinh tự nhận role, không cần duyệt. Đăng lại bảng nộp đơn: `/panelgianhap`.

### ✅ Điểm danh
1. `/diemdanh ten ngay gio kenh` — chọn kênh **#điểm-danh-bang-chiến** (scrim: #điểm-danh-scrim). Bot chỉ nhắc DM theo sự kiện ở kênh bang chiến.
2. `/nhacdiemdanh` — nhắc DM: chưa điểm danh / chưa chắc chắn / vào game 30 phút. Kết quả báo ở #setting-bot.
3. `/danhsach` · `/ghichu` · `/xemvitri thanhvien:@…` · `/xoa message_id` (đóng sự kiện)
4. `/thongkevang thang` (⚠️ vắng 3 buổi, 🚨 từ 4) · `tongquan` · `ghichu thanhvien noidung` (nhập `xoa` để xoá)

### 📜 Sau trận
Thứ tự gợi ý: `/taotran` → `/chienbao` → `/themvideo`.
• `/chienbao anh1 [anh2] [ngay] [ghichu]` — Sử Quan đọc ảnh (PNG/JPG/WEBP ≤ 8MB), khoảng 30–60 giây, đăng bài ở diễn đàn **thiên-thư-báo** kèm ảnh gốc. **Luôn đọc lại số liệu và tên người trước khi để nguyên.**
• `/taotran ngay(DD/MM/YYYY) loai(BANG CHIẾN | SCRIM) doi2 [doi1]` — tạo bài ở **thần-thức┃pov**, gắn tag đúng loại.
• `/themvideo baidang link(YouTube) [ghichu]` — chọn bài từ danh sách, bot gửi link vào bài.

### 🩺 Ticket khám acc
`/xemticket` (lọc theo trạng thái, người nhận, phái, hướng). Bỏ nhận, khám xong, hủy: người khám / người tạo / ban quản trị. Ticket chỉ dành cho Bang Chúng.

### 🔧 Kỹ thuật (Trí Giả Cơ, người vận hành)
Cập nhật bot: `git pull`, `npm install`, khởi động lại, `npm run deploy` nếu có lệnh mới. `scripts/setup-onboarding.js` (`--enable` / `--disable`) · `scripts/lock-channels.js` (`--apply` / `--rollback`). Đổi danh sách ban quản trị: sửa `src/shared/staff.js`.
