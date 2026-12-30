<div align="center">

<img src="assets/icon.png" width="104" alt="">

# Pair Browser

### Chỉ vào chỗ lỗi. Agent sửa cho bạn.

Trình duyệt cho bạn và coding agent của bạn. Dùng được với Claude Code, Codex, Gemini CLI, VS Code và mọi agent hỗ trợ MCP.

**macOS · Windows · Linux · mã nguồn mở**

[**Cài đặt**](#cài-đặt) · [Kết nối agent](#kết-nối-agent) · [English](README.md)

</div>

![Trang giỏ hàng có nút thanh toán lòi ra khỏi khung. Bên phải hiện đúng tên component CheckoutButton và ghi chú nhờ căn lại.](assets/demo.png)

Bạn biết nút nào đang lỗi, còn agent thì không. Thế là bạn gõ *"cái nút xanh, góc dưới bên phải, không phải, cái kia cơ"*, dán thêm tấm ảnh, rồi ngồi nhìn nó sửa nhầm file.

**Ở đây bạn chỉ cần bấm vào nó:**

1. **Bấm** vào nút bị lệch.
2. **Viết** "căn lại cái này".
3. **Dán** cho agent. Nó nhận được React component, style và ảnh chụp. Nếu dùng Vite và React 19 thì có luôn đúng file, đúng dòng.

Sau đó nó sửa code rồi tự kiểm lại trong tab riêng, còn bạn ngồi xem con trỏ của nó chạy.

## Vì sao bạn sẽ thích

| Bây giờ | Với Pair Browser |
|---|---|
| Tả giao diện bằng chữ | Bấm vào là xong. Agent có component, style và ảnh |
| "Nó đang làm gì trong đó vậy?" | Agent có con trỏ riêng, gắn tên. Xem nó di chuyển, bấm, gõ |
| Đăng xuất, vào admin, lại đăng xuất | Admin bên trái, khách bên phải, cả hai cùng đăng nhập |
| Gom lỗi từ ba tab DevTools | Mục **Lỗi** gom sẵn. Một nút gửi hết |
| `localhost:3000` là nhánh nào? | Nhánh git hiện ngay trên thanh địa chỉ |
| Các agent đá nhau ra khỏi tài khoản | Mỗi tài khoản test có cookie riêng |
| "Nó vừa mở production à?" | Agent chỉ mở được trang bạn cho phép |
| Token lọt vào đoạn chat | JWT và trường token bị che trước khi agent thấy |
| Mỗi cú click agent lại phải đọc lại trang | Một lệnh chạy cả chuỗi bước, chỉ trả về phần thay đổi |

**Dùng cả ngày cũng được.** Có sẵn chặn quảng cáo (cả YouTube), lưu mật khẩu, lấy bookmark từ trình duyệt cũ, hình trong hình và tab tự ngủ. Qua bốn vòng [đo RAM](#ram), vòng nào nó cũng tốn ít hơn Brave.

Nó không cài được extension và không xem được Netflix. Đọc [những gì nó không làm](#những-gì-nó-không-làm) trước khi chuyển hẳn.

## Cho lập trình web

- **Profile**: mở một trang bằng nhiều tài khoản cùng lúc, mỗi profile giữ đăng nhập riêng. Đặt tên và màu cho từng profile, xem profile đang dùng tài khoản Google nào, và chuyển qua lại: tab gom nhóm theo profile, nhóm đang dùng thì mở ra. Pair Browser chỉ hỏi Google tên và ảnh tài khoản khi profile đó đã đăng nhập Google.
- **Lưới**: xem các tab cạnh nhau, mỗi trang 9 tab (⌘⇧G), hoặc một trang ở cỡ desktop, tablet, điện thoại.
- **Lệnh**: gõ `>` ở thanh địa chỉ để mở trang bằng profile khác, sang environment khác, làm chậm mạng, ngắt mạng, đổi light / dark.
- **Request** liệt kê request GraphQL và REST kèm dữ liệu gửi đi, nhận về. Bấm một nút là giả được response lỗi, rỗng hoặc chậm, hoặc copy thành cURL.
- **Lưu trữ** xem và sửa cookie, local storage, session storage. Agent không có tool cho phần này.
- **Component React**: React DevTools chính thức (component và profiler) của trang, mở ở cửa sổ riêng. Lúc mở, trang tải lại một lần.
- **Ghi các bước**: làm một lần, sau đó chạy lại hoặc đưa các bước cho agent. Ô mật khẩu, thẻ, mã OTP và API key được bỏ qua khi trang có đánh dấu hoặc đặt tên rõ; nên xem lại các bước trước khi gửi.
- **Vẽ lên ảnh chụp** (⌘⇧S): khung, mũi tên, số, che chỗ riêng tư, rồi gửi, copy hoặc lưu.
- JSON hiện dạng cây.

## Dùng hằng ngày

- **Tiếng Việt và tiếng Anh**, theo ngôn ngữ của máy. Đổi trong **Cài đặt > Chung > Ngôn ngữ**.
- **Công cụ** trên thanh công cụ gom lưới, chặn quảng cáo, hình trong hình, bảng bên phải và nhiều thứ khác, mỗi món có một dòng giải thích. Ghim món hay dùng thì icon của nó hiện sẵn trên thanh công cụ.
- **Chặn quảng cáo** là công tắc trong Công cụ, chặn cả quảng cáo YouTube, bằng bộ lọc mã nguồn mở của Ghostery. Trang dev của bạn thì không đụng tới.
- **Mật khẩu đã lưu** được mã hoá bằng keychain của máy, tự điền sau lần bấm hoặc gõ phím đầu tiên trên trang, nhập được từ file CSV của browser khác. Agent không lấy được.
- **Trang nguy hiểm** có trong danh sách lừa đảo / mã độc công khai thì bị chặn trước khi tải.
- **Tab nền tự ngủ** sau 10 phút để trả lại RAM. Tab đang phát tiếng, dùng camera, có thứ bạn đang gõ hoặc tick dở, hay có hỏi trước khi rời trang thì không ngủ.
- Mở lại app là có lại các tab cũ, chỉ tải tab đang xem.
- **Ghim tab**, và **tab set**: lưu các tab đang mở dưới một tên, sau này mở lại cả nhóm. Bấm chuột phải vào tab để xem thêm.
- **Đồng bộ** bookmark, bộ tab, environment và tên profile giữa các máy qua một thư mục trong iCloud, Google Drive, Dropbox hay OneDrive của chính bạn. Không cần tài khoản, không có server. Mật khẩu, phiên đăng nhập và lịch sử không được đồng bộ, còn file trong thư mục đó thì không mã hoá.
- **Ô địa chỉ**: gõ `@yt mèo` để tìm trên YouTube (còn có `@gh`, `@maps`, `@img`, `@wiki`, `@npm`, `@mdn`, `@so`), gõ `12*3.5` là ra kết quả, gõ `>` để thấy mọi lệnh: đổi máy tìm kiếm, tốc độ video, lưu PDF, copy link bỏ phần theo dõi, đóng tab trùng.
- **Chế độ đọc** chỉ giữ lại bài viết. **Dịch bằng Google** mở bản dịch; địa chỉ trang được gửi cho Google nên không dùng được ở profile private và trang dev.
- Kéo thả tab, tab private, lịch sử (⌘Y), file đã tải (⌘J), bookmark có thanh riêng dưới ô địa chỉ (⇧⌘B để ẩn hiện; nhập được từ Chrome, Brave, Cốc Cốc, Edge), tìm trong trang, picture in picture, chụp cả trang, lấy mã màu, xoá dữ liệu từng trang, hỏi quyền camera / micro / vị trí, pop-up chỉ mở khi bạn bấm.
- Vào trang thường thì panel dev tự ẩn và app không ghi lại gì.

## RAM

6 trang giống nhau, profile trắng, đo lần lượt từng browser trên Mac 16 GB, bốn vòng (`footprint` của macOS, cộng mọi process). Nội dung trang đổi giữa các vòng nên chỉ so trong cùng một cột.

| | Vòng 1 | Vòng 2 | Vòng 3 | Vòng 4 (bản hiện tại) |
|---|---|---|---|---|
| Pair Browser | 807 MB | 835 MB | 661 MB | 743 MB |
| Pair Browser khi tab nền ngủ | 388 MB | 485 MB | 455 MB | 535 MB |
| Brave | 957 MB | 1.048 MB | 1.654 MB | 988 MB |
| Chrome | 1.451 MB | chưa đo | 1.783 MB | chưa đo |
| Cốc Cốc | 1.791 MB | chưa đo | chưa đo | chưa đo |

Cùng một nhân nên trang nặng vẫn nặng, phần chênh nằm ở những thứ quanh nó. Chrome và Brave cũng cho tab ngủ được, phần đó chưa so.

Mở nhiều tab thì có **lưới nhẹ**: trang đang dùng thì chạy, các trang còn lại là ảnh chụp và ngủ. Đo bằng bài Wikipedia, đang mở lưới:

| | Chạy hết | Lưới nhẹ, tab đã ngủ |
|---|---|---|
| 20 tab | 2.243 MB | 406 MB |
| 50 tab | 7.370 MB | 294 MB |

Tab ngủ thì không làm gì cho tới khi bạn bấm vào. Tab chat hay dashboard thì bấm chuột phải vào tab, chọn **Giữ chạy ở nền**.

## Những gì nó không làm

- Không có extension, passkey, và không xem được video DRM (Netflix, Spotify).
- Danh sách trang nguy hiểm nhỏ hơn Google Safe Browsing mà Chrome dùng.
- Cập nhật chờ bạn bấm: app hiện nút **Update**, tự tải bản mới, kiểm tra file rồi mở lại. Nên bấm sớm, vì bản vá bảo mật của Chromium chỉ có trong bản mới. Riêng bản `.deb` thì mở trang tải. App hỏi GitHub 2 lần mỗi ngày, tắt bằng `checkUpdates: false`.
- Bản Windows chưa được chạy thử bằng tay.
- `file:line` cần Vite dev server ở localhost và React 19 chế độ development. Nơi khác vẫn có phần tử, style và ảnh.
- Không tự đẩy tin nhắn vào agent được. Nút Send copy sẵn câu nhắn để bạn dán.
- Không thay lần kiểm tra cuối trên browser mà người dùng thật đang xài.

## Cài đặt

Tải file cho máy của bạn ở mục [Releases](https://github.com/DinhVietKhoi/pair-browser/releases): `.dmg` cho macOS, `.exe` cho Windows, `.AppImage` hoặc `.deb` cho Linux.

Bản cài chưa ký với Apple và Microsoft nên lần đầu mở sẽ bị chặn. Chỉ phải làm một lần, các bản sau cập nhật ngay trong app.

- **macOS báo "Apple could not verify…"**: vào **System Settings > Privacy & Security**, kéo xuống mục Security, bấm **Open Anyway**.
- **macOS báo "is damaged"**: bấm Cancel, rồi chạy `xattr -dr com.apple.quarantine "/Applications/Pair Browser.app"` trong terminal. Lệnh này gỡ dấu "tải từ internet".
- **Windows SmartScreen**: bấm **More info** rồi **Run anyway**.
- **macOS hỏi quyền đọc Desktop hay Documents**: chỉ hỏi sau khi bạn bấm **Hiện tên nhánh** hoặc mở kết quả test, vì project nằm trong thư mục đó. Cập nhật xong sẽ hỏi lại vì app chưa ký.
- **Linux AppImage**: `chmod +x` file đó rồi mở.

Chạy từ mã nguồn (Node 22 trở lên): `npm install` rồi `npm start`.

## Kết nối agent

Mở **Cài đặt > Agent** (⌘,), bấm **Copy tin nhắn** rồi dán vào chat của agent, nó tự kết nối. Muốn tự làm thì cũng ở trang đó có sẵn lệnh cho Claude Code, Codex, Gemini CLI, VS Code, và cấu hình cho Cursor hay agent khác chạy được MCP server trên máy.

Chỉ làm một lần. Từ đó:

- Agent vừa mở phiên là hiện trên thanh công cụ, kèm thư mục nó đang làm.
- App đang tắt thì agent tự mở ở lần gọi đầu tiên.
- Agent nào cũng nhận cùng một bộ quy tắc làm việc qua MCP, bạn không phải tự viết. Agent nào bỏ qua thì bấm **Copy quy tắc** rồi dán vào `AGENTS.md` hoặc file rule của nó.

## Cách dùng

1. Bật dev server rồi chọn nó ở màn mở đầu.
2. Bấm **⌘⇧E**, chọn phần tử, ghi cần đổi gì, bấm **Gửi**.
3. Dán vào agent. Nút Send đã copy sẵn câu nhắn để agent đọc ghi chú của bạn.

Phím tắt, danh sách tool, bảo mật và cách tìm số dòng: xem [README tiếng Anh](README.md).

## Test chạy nền

Thêm `--isolated` vào lệnh MCP thì mỗi phiên agent có một browser ẩn riêng, cookie trống, xong phiên là xoá. Nhiều agent test cùng lúc được. Thêm `--show` nếu muốn nhìn. `config.mjs` vẫn áp dụng, còn profile đã lưu và phiên đăng nhập thì không.

Agent bấm, gõ, kéo thả, upload file, trả lời hộp confirm, giả response GraphQL / REST, bóp mạng và CPU, chạy JavaScript trong tab của nó và đo tốc độ tải trang. File upload phải nằm trong thư mục temp, `shotsDir` hoặc `fileRoots`.

- `check`: một lượt gọi soi cả trang ở sáng, tối, máy tính, điện thoại. Trả tối đa 15 dòng: tràn ngang, chữ bị cắt, cột lệch, chữ mờ, lỗi console, request lỗi, kèm `file:dòng` khi chạy dev và ảnh cắt đúng chỗ. Thêm `data: true` thì thử luôn dữ liệu trống, chữ rất dài, nhiều dòng, thiếu field, lỗi server, mạng chậm.
- `save_flow`, `run_flow`: lưu các bước agent vừa làm thành kịch bản có tên rồi gọi tên để chạy lại, chỉ báo bước hỏng. Mật khẩu không bao giờ được lưu.
- `compare`: so hai ảnh theo pixel, hoặc so hai trang theo vai trò (tiêu đề, nút, ô nhập, tag, bảng) để thấy chỗ lệch cỡ chữ, khoảng cách, màu.
- `report`: một trang HTML đạt / hỏng kèm ảnh cho người xem.

### Bộ test Playwright của bạn

Chạy test có sẵn của dự án, đứng ở thư mục dự án đó. Không sửa spec, không thêm gì vào dự án:

```sh
node "<thư mục dữ liệu>/playwright-test.mjs" e2e/login.spec.ts --workers 5
```

Tham số giống `playwright test`, dùng đúng config, `webServer`, reporter và `@playwright/test` của dự án. Mỗi worker có một Pair Browser ẩn riêng, thêm `--headed` nếu muốn nhìn. Dự án chạy test qua script riêng thì đặt `NODE_OPTIONS="--import=file:///<thư mục dữ liệu>/playwright-test.mjs"` (dấu cách trong đường dẫn viết là `%20`).

Chỉ project `chromium` chạy trên Pair, `firefox` và `webkit` vẫn mở như thường. Không quay video; trace chỉ có các bước của test, không có hình trang. HTTP credentials, proxy và client certificate chưa hỗ trợ, gặp thì test dừng và báo rõ. Đồng hồ giả dùng chung cho các context đang mở cùng lúc.

Script tự viết cũng gọi được:

```js
import { launch } from '<thư mục dữ liệu>/playwright.mjs';
const browser = await launch(chromium); // thay cho chromium.launch()
const context = await browser.newContext();
```

Trang là trang Playwright bình thường. Option chưa hỗ trợ (ví dụ quay video) sẽ báo lỗi chứ không bị bỏ qua.

Hai file này nằm trong thư mục dữ liệu của app sau lần mở đầu tiên: macOS `~/Library/Application Support/pair-browser`, Windows `%APPDATA%\pair-browser`, Linux `~/.config/pair-browser`.

## Cấu hình

Chưa cấu hình thì agent chỉ mở được localhost. Muốn cho thêm host, chặn production, đăng nhập bằng tài khoản test hay hiện tiến độ test thì copy [`config.example.mjs`](config.example.mjs) vào:

- macOS: `~/Library/Application Support/pair-browser/config.mjs`
- Windows: `%APPDATA%\pair-browser\config.mjs`
- Linux: `~/.config/pair-browser/config.mjs`

`projects` khai cách đăng nhập riêng cho từng site, có cả mã 2FA. Hết phiên thì lần mở trang kế tiếp tự đăng nhập lại. Kịch bản lưu trong thư mục `flows` cạnh `config.mjs`, mỗi dự án một thư mục.

File này chạy như code bên trong app, nên chỉ để code bạn tin. Nó nằm ngoài repo, nhờ vậy host và tài khoản của bạn không lọt vào git.

## Giấy phép

[MIT](LICENSE)
