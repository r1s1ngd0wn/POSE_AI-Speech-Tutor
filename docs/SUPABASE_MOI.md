# Tạo database Supabase mới cho POSE

Hướng dẫn ngắn để dựng một project Supabase riêng cho AI Speech Tutor. Không ghi khóa bí mật vào repo.

## 1. Tạo project

1. Vào https://supabase.com/dashboard, bấm **New project**.
2. Đặt tên (ví dụ `pose-speech-tutor`), chọn region gần người dùng (Singapore `ap-southeast-1` cho Việt Nam).
3. Đặt **Database password** mạnh và lưu vào trình quản lý mật khẩu. Không gửi qua chat.

## 2. Chạy migration

Cách nhanh nhất là Supabase CLI, chạy trong thư mục gốc của repo:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>   # project-ref nằm trong URL dashboard
npx supabase db push                             # chạy mọi file trong supabase/migrations theo thứ tự
```

Hoặc mở **SQL Editor** và dán từng file trong `supabase/migrations/` theo thứ tự tên file.
Các migration RAG cần extension `vector`; Supabase có sẵn, `db push` sẽ bật nó.

## 3. Lấy thông tin kết nối

| Biến | Lấy ở đâu | Đặt ở |
|---|---|---|
| `DATABASE_URL` | **Connect** > **Session pooler** (cổng 5432), thay `[YOUR-PASSWORD]` | chỉ backend |
| `SUPABASE_URL` | **Project Settings** > **API** > Project URL | backend và frontend (`VITE_SUPABASE_URL`) |
| `SUPABASE_ANON_KEY` | **Project Settings** > **API Keys** > anon / publishable | backend và frontend (`VITE_SUPABASE_ANON_KEY`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Project Settings** > **API Keys** > service_role / secret | chỉ backend, không bao giờ ở frontend |
| `TUTOR_PIN_SECRET` | tự tạo: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` | chỉ backend |

Ghi chúng vào `backend/.env` và `frontend/.env` (kiểm tra `.env` nằm trong `.gitignore`, không commit), và vào biến môi trường
trên Render/Vercel khi deploy.

## 4. Kiểm tra

```bash
cd backend
npm ci
npm start            # nếu DATABASE_URL sai, server dừng ngay khi khởi động
curl http://localhost:4000/api/health
```

Backend kết nối bằng `DATABASE_URL` với role của chính nó (`postgres`). Các bảng `tutor_*` đã thu hồi mọi quyền
của `anon` và `authenticated`, nên trình duyệt không đọc được, còn backend vẫn đọc ghi được (đã sửa lỗi
`SET LOCAL ROLE authenticated` làm backend bị `permission denied`).

Đăng nhập Google, tài khoản test và admin: xem `docs/SETUP.md` mục 3 và 4.
