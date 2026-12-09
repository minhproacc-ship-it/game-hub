# GAME HUB

Ứng dụng quản lý và khởi động game trên Windows: thêm file `.exe` vào hub một lần, sau đó chạy game, tìm kiếm, lọc theo danh mục và xem thống kê chơi — tất cả trong một giao diện neon.

Game Hub là app desktop dùng Electron: mở lên là một cửa sổ riêng kiểu Steam, không cần trình duyệt, dữ liệu game của bạn lưu ngay trên máy.

## Tính năng

- **Thêm game 3 cách**: chọn file `.exe` qua hộp thoại Browse, dán trực tiếp đường dẫn, hoặc **Scan Folder** để quét cả thư mục game (VD `D:\Games`) và thêm hàng loạt — những file cài đặt/gỡ cài đặt tự động bị bỏ tích.
- **Khởi động game trong 1 click**: nhấn nút Play trên thẻ game, game mở lên trực tiếp; nhấn đúp vào thẻ cũng chạy được.
- **Thống kê chơi**: số lần chơi, lần cuối chơi, tổng thời gian chơi — nhãn **Running** nhấp nháy khi game đang chạy từ hub.
- **Ảnh bìa + thông tin**: gắn ảnh bìa (chọn file ảnh hoặc dán URL), đổi tên hiển thị, thêm mô tả, danh mục.
- **Yêu thích**: đánh dấu sao, game yêu thích tự động ghim lên đầu danh sách.
- **Tìm kiếm & danh mục**: ô tìm kiếm theo tên + bộ lọc danh mục ở thanh bên.
- **Menu tùy chỉnh trên mỗi thẻ game**: Play / Run as administrator / Edit / Show in Explorer / Remove (chỉ xóa khỏi hub, không xóa file game).

## Yêu cầu

- Windows 10/11
- Node.js LTS (18 trở lên) — tải tại [https://nodejs.org](https://nodejs.org)

## Cài đặt và chạy

```bash
git clone https://github.com/minhproacc-ship-it/game-hub.git
cd game-hub
npm install
npm start
```

> Nếu đã tải file ZIP: giải nén, mở terminal tại thư mục vừa giải nén rồi chạy `npm install` và `npm start`.
> Lần đầu `npm install` sẽ tải Electron (khoảng 100 MB) nên có thể mất vài phút.

## Build file .exe cài đặt

Muốn dùng Game Hub như một phần mềm Windows bình thường (không cần Node.js), chạy:

```bash
npm install
npm run dist
```

- Kết quả: **`dist/GameHub-Setup-1.0.0.exe`** — bộ cài chuẩn (chọn được thư mục cài, có shortcut Desktop + Start Menu).
- Muốn bản portable (một file `.exe` chạy ngay, không cần cài): `npm run dist:portable` → `dist/GameHub-Portable-1.0.0.exe`.
- Lần build đầu sẽ tải thêm bộ Electron cho Windows (~100 MB) nên có thể mất vài phút, những lần sau nhanh hơn nhiều.
- Icon app (logo neon GH) được **tự tạo** trước khi build bởi `scripts/make-icon.js` (muốn tạo tay: `npm run icon`), chỉ dùng Node thuần — không cần cài thêm gì.
- App không được ký số điện tử nên lần chạy đầu Windows SmartScreen có thể hiện cảnh báo — nhấn **More info → Run anyway**.

Kiểm tra nhanh logic bằng `npm test` (tách tham số launch, lọc file cài đặt/gỡ cài đặt, quét thư mục).

## Hướng dẫn nhanh

1. Chạy `npm start` — cửa sổ Game Hub mở ra.
2. Nhấn **Add Game**:
   - **Browse...** để chọn file `.exe` của game (tên game tự động điền theo tên file),
   - hoặc dán đường dẫn vào ô **Executable path** (VD `D:\Games\MyGame\MyGame.exe`),
   - thêm ảnh bìa, danh mục (Action, RPG, Racing...), mô tả nếu muốn — nhấn **Save Game**.
3. Di chuột lên thẻ game, nhấn nút Play màu neon để chơi.
4. Game nhiều? Nhấn **Scan Folder**, chọn thư mục gốc chứa các game, tích chọn file `.exe` muốn thêm rồi nhấn **Add Selected**.

Dữ liệu (danh sách game, ảnh bìa) được lưu tại `%APPDATA%\Game Hub\` (file `games.json` + thư mục `covers`), không ảnh hưởng gì đến các file game gốc của bạn. Muốn sao lưu hub: copy 2 mục này là đủ.

## Game không khởi động được?

Thử theo thứ tự sau:

1. **Đọc thông báo lỗi vàng ở góc màn hình** — hub hiển thị lý do cụ thể (đường dẫn sai, thiếu quyền admin, game thoát ngay với mã lỗi...).
2. **Kiểm tra đường dẫn**: mở **Edit** trên thẻ game, chắc chắn file `.exe` vẫn tồn tại (game bị di chuyển/gỡ sẽ không chạy được). Dán path kèm dấu ngoặc kép (`"D:\..."`) cũng không sao — hub tự bỏ dấu ngoặc.
3. **Chạy với quyền admin**: nhiều game yêu cầu quyền Administrator. Mở menu ⋮ trên thẻ game → **Run as administrator** rồi xác nhận hộp thoại UAC của Windows. Game bắt buộc admin mà chạy thường sẽ báo lỗi `EACCES` / mã 740.
4. **Shortcut `.lnk`**: thêm game bằng file shortcut cũng chạy được — hub tự lần theo shortcut tới `.exe` thật (kèm tham số và thư mục làm việc của shortcut) để tính giờ chơi. File `.bat` / `.cmd` cũng hỗ trợ.
5. **Vẫn không được?** Game có thể thiếu DirectX / VC++ Redistributable, bị antivirus chặn, hoặc Windows SmartScreen khoá file tải về — game mở rồi tắt ngay (thông báo "exited immediately") thường rơi vào nhóm này.

Lưu ý: game chạy **độc lập** với hub — thoát hub, game vẫn chạy bình thường; game đặt trong thư mục của chính nó (đúng cách các launcher game hoạt động), có thể đổi thư mục này trong **Edit** nếu game cần.

## Cấu trúc dự án

```
game-hub/
  main.js              # Tiến trình chính: cửa sổ, chạy game, lưu dữ liệu, quét thư mục
  preload.js           # Cầu nối an toàn giữa UI và main process (IPC + contextIsolation)
  lib/utils.js         # Hàm dùng chung: tách tham số, quét .exe (pure Node, dễ test)
  renderer/
    index.html         # Bố cục UI
    styles.css         # Chủ đề neon cyberpunk
    renderer.js        # Logic UI: thẻ game, tìm kiếm, form, menu, toast
  scripts/
    make-icon.js       # Tạo icon app (build/icon.png) - pure Node, không cần thư viện
    test-utils.js      # Unit test cho lib/utils.js (npm test)
  package.json         # Cấu hình app + electron-builder (npm run dist)
```

## Ghi chú kỹ thuật

- **Bảo mật**: UI chạy trong renderer riêng biệt, không có quyền truy cập Node.js trực tiếp; mọi hành động (chạy game, chọn file, lưu dữ liệu) đi qua IPC thông qua `preload.js` với `contextIsolation` bật.
- **`renderer.js` được bọc trong IIFE một cách có chủ đích**: `preload.js` expose `window.hub` bằng `contextBridge` (thuộc tính global non-configurable). Nếu khai báo `const hub = ...` ở top-level thì sẽ vướng lỗi *"Identifier 'hub' has already been declared"* — lỗi SyntaxError này giết cả file script, mọi nút bấm đều "chết". Phạm vi hàm tránh được xung đột này.
- **Thời gian chơi** được tính bằng cách theo dõi tiến trình game được khởi động từ hub. Một số game có launcher tự thoát ngay sau khi mở game chính thì thời gian có thể lệch — đây là giới hạn kỹ thuật bình thường.
- **Cách khởi động game**: dùng `child_process.spawn` với `detached: true` + `stdio: 'ignore'` — game chạy độc lập với hub và không bị nghẽn ống stdout; thư mục làm việc mặc định là thư mục chứa file game. Chạy admin dùng PowerShell `Start-Process -Verb RunAs` (hub vẫn theo dõi được thời gian chơi qua tiến trình wrapper). Các hàm dựng lệnh PowerShell nằm ở `lib/utils.js` và có unit test.
- **Xem UI không cần Electron**: mở `renderer/index.html` bằng trình duyệt, app sẽ chạy ở chế độ demo với dữ liệu mẫu (không chạy được game thật).
- Không có file `.exe` nào được đưa vào repo này — Game Hub chỉ lưu **đường dẫn** đến game trên máy bạn.

## License

MIT — xem file [LICENSE](LICENSE).
