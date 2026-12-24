<img src="assets/icon.png" width="112" alt="">

# Pair Browser

Browser riêng để làm web cùng coding agent. Bạn bấm vào một chỗ trên trang và ghi cần đổi gì. Agent nhận được React component, file và số dòng, style, ảnh chụp, rồi sửa code và tự kiểm lại trong tab riêng của nó.

[English](README.md)

![Màn mở đầu của Pair Browser](assets/start.png)

## Bất cập hiện tại

Chrome hằng ngày đang giữ mail, chat và tài khoản cá nhân. Nó cũng là chỗ bạn code, test, và là chỗ agent làm việc. Cả hai bên đều vướng.

**Phía bạn**

- Muốn báo một lỗi UI thì phải tả bằng chữ hoặc dán ảnh. Agent phải tự mò xem đó là component nào, có khi sửa nhầm chỗ.
- Tab công việc, tab cá nhân, extension, tài khoản nằm chung một cửa sổ.
- Chạy nhiều git worktree thì nhìn `localhost:3000` không biết đang xem nhánh nào.
- Lỗi console, request lỗi, lỗi build nằm mỗi nơi một ít, phải copy tay.

**Phía agent**

- Tool browser thông thường làm từng cú click một. Mỗi lần click lại phải đọc lại trang, mỗi lần đọc là tốn token.
- Nhiều agent chung một browser thì chung cookie, người này đăng nhập là người kia bị đá ra.
- Không có gì chặn agent mở nhầm production.
- Token trong URL và response có thể lọt vào đoạn chat.

## Pair Browser giải quyết thế nào

| Bất cập | Trong Pair Browser |
|---|---|
| Phải tả UI bằng chữ | Bấm **Chỉ cho agent**, chọn phần tử, ghi yêu cầu, bấm Send. Agent đọc được component, `file:line`, style và ảnh. |
| Tab lẫn lộn | App riêng, cookie riêng. Tab của agent có dấu riêng và tách khỏi tab của bạn. |
| Không thấy agent đang làm gì | Agent có con trỏ chuột riêng, gắn tên. Mở tab của nó là thấy nó di chuyển, bấm, gõ. |
| Không biết đang ở nhánh nào | Thanh địa chỉ hiện nhánh git của dev server. Màn mở đầu liệt kê các server đang chạy. |
| Lỗi nằm rải rác | **Lỗi** gom lỗi console, exception, network, GraphQL. Một nút gửi hết cho agent. |
| Mỗi lệnh một cú click | `act` chạy cả chuỗi thao tác, tự chờ sau mỗi bước, chỉ trả phần thay đổi kèm toast, request, lỗi. |
| Agent đá phiên của nhau | Mỗi tài khoản một kho cookie riêng. Hai agent không dùng chung một tài khoản cùng lúc. |
| Lỡ tay vào production | Agent chỉ mở được host bạn cho phép. Host bị chặn thì không ai mở được, kể cả bạn. |
| Lộ token | JWT và các trường token bị che trước khi kết quả tới agent. |

Ngoài ra còn giả response GraphQL (lỗi, rỗng, chậm) mà không sửa code, xem trang ở các bề ngang cố định, so hai ảnh chụp, theo dõi lượt test đang chạy.

## Cho lập trình web

- **Profile**: mở một trang bằng nhiều tài khoản cùng lúc, mỗi profile giữ đăng nhập riêng. Đặt tên và màu cho từng profile, xem profile đang dùng tài khoản Google nào, chuyển qua lại, và chỉ hiện tab của profile đang dùng. Pair Browser chỉ hỏi Google tên và ảnh tài khoản khi profile đó đã đăng nhập Google.
- **Grid**: xem tối đa 9 tab đang chạy cạnh nhau (⌘⇧G), hoặc một trang ở cỡ desktop, tablet, điện thoại.
- **Lệnh**: gõ `>` ở thanh địa chỉ để mở trang bằng profile khác, sang environment khác, làm chậm mạng, ngắt mạng, đổi light / dark.
- **Request** liệt kê request GraphQL và REST kèm dữ liệu gửi đi, nhận về. Bấm một nút là giả được response lỗi, rỗng hoặc chậm, hoặc copy thành cURL.
- **Lưu trữ** xem và sửa cookie, local storage, session storage. Agent không có tool cho phần này.
- **Component React**: React DevTools chính thức (component và profiler) của trang, mở ở cửa sổ riêng. Lúc mở, trang tải lại một lần.
- **Ghi các bước**: làm một lần, sau đó chạy lại hoặc đưa các bước cho agent. Ô mật khẩu, thẻ, mã OTP và API key được bỏ qua khi trang có đánh dấu hoặc đặt tên rõ; nên xem lại các bước trước khi gửi.
- **Vẽ lên ảnh chụp** (⌘⇧S): khung, mũi tên, số, che chỗ riêng tư, rồi gửi, copy hoặc lưu.
- JSON hiện dạng cây.

## Dùng hằng ngày

- **Chặn quảng cáo** là công tắc trên thanh công cụ, chặn cả quảng cáo YouTube, bằng bộ lọc mã nguồn mở của Ghostery. Trang dev của bạn thì không đụng tới.
- **Mật khẩu đã lưu** được mã hoá bằng keychain của máy, tự điền sau lần bấm hoặc gõ phím đầu tiên trên trang, nhập được từ file CSV của browser khác. Agent không lấy được.
- **Trang nguy hiểm** có trong danh sách lừa đảo / mã độc công khai thì bị chặn trước khi tải.
- **Tab nền tự ngủ** sau 10 phút để trả lại RAM. Tab đang phát tiếng, dùng camera, có thứ bạn đang gõ hoặc tick dở, hay có hỏi trước khi rời trang thì không ngủ.
- Mở lại app là có lại các tab cũ, chỉ tải tab đang xem.
- **Ghim tab**, và **tab set**: lưu các tab đang mở dưới một tên, sau này mở lại cả nhóm. Bấm chuột phải vào tab để xem thêm.
- **Đồng bộ** bookmark, bộ tab, environment và tên profile giữa các máy qua một thư mục trong iCloud, Google Drive, Dropbox hay OneDrive của chính bạn. Không cần tài khoản, không có server. Mật khẩu, phiên đăng nhập và lịch sử không được đồng bộ, còn file trong thư mục đó thì không mã hoá.
- **Ô địa chỉ**: gõ `@yt mèo` để tìm trên YouTube (còn có `@gh`, `@maps`, `@img`, `@wiki`, `@npm`, `@mdn`, `@so`), gõ `12*3.5` là ra kết quả, gõ `>` để thấy mọi lệnh: đổi máy tìm kiếm, tốc độ video, lưu PDF, copy link bỏ phần theo dõi, đóng tab trùng.
- **Chế độ đọc** chỉ giữ lại bài viết. **Dịch bằng Google** mở bản dịch; địa chỉ trang được gửi cho Google nên không dùng được ở profile private và trang dev.
- Kéo thả tab, tab private, lịch sử (⌘Y), file đã tải (⌘J), bookmark (nhập được từ Chrome, Brave, Cốc Cốc, Edge), tìm trong trang, picture in picture, chụp cả trang, lấy mã màu, xoá dữ liệu từng trang, hỏi quyền camera / micro / vị trí, pop-up chỉ mở khi bạn bấm.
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

App có tiếng Việt và tiếng Anh. Mặc định theo ngôn ngữ của máy, đổi trong **Cài đặt > Chung > Ngôn ngữ**.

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

Agent bấm, gõ, kéo thả, upload file, trả lời hộp confirm, giả response GraphQL / REST, soát độ tương phản, tên nút, chữ bị cắt và focus (`audit`), bóp mạng và CPU, chạy JavaScript trong tab của nó và đo tốc độ tải trang. File upload phải nằm trong thư mục temp, `shotsDir` hoặc `fileRoots`.

Script Playwright cũng chạy được, file nằm trong thư mục dữ liệu của app sau lần mở đầu tiên:

```js
import { launch } from '<thư mục dữ liệu>/playwright.mjs';
const browser = await launch(chromium); // thay cho chromium.launch()
const context = await browser.newContext();
```

Trang là trang Playwright bình thường. Context hỗ trợ cookies, routes, init script, sự kiện và `waitForEvent`, popup, cấp quyền, ngắt mạng, `storageState`, `request`, múi giờ, ngôn ngữ, viewport, device scale, `ignoreHTTPSErrors` và `baseURL`. Option chưa hỗ trợ (ví dụ quay video) sẽ báo lỗi chứ không bị bỏ qua. Chưa có tracing.

## Cấu hình

Chưa cấu hình thì agent chỉ mở được localhost. Muốn cho thêm host, chặn production, đăng nhập bằng tài khoản test hay hiện tiến độ test thì copy [`config.example.mjs`](config.example.mjs) vào:

- macOS: `~/Library/Application Support/pair-browser/config.mjs`
- Windows: `%APPDATA%\pair-browser\config.mjs`
- Linux: `~/.config/pair-browser/config.mjs`

File này chạy như code bên trong app, nên chỉ để code bạn tin. Nó nằm ngoài repo, nhờ vậy host và tài khoản của bạn không lọt vào git.

## Giấy phép

[MIT](LICENSE)
