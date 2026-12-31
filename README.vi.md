<div align="center">

<a href="https://github.com/DinhVietKhoi/pair-browser/releases"><img src="assets/readme/banner-vi.png" width="100%" alt="Pair Browser. Chỉ vào chỗ lỗi. AI sửa cho bạn."></a>


[![Tải về macOS · chip Apple](https://img.shields.io/badge/T%E1%BA%A3i%20v%E1%BB%81-macOS%20%C2%B7%20chip%20Apple-5B3DF5?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-mac-arm64.dmg) [![Tải về macOS · Intel](https://img.shields.io/badge/T%E1%BA%A3i%20v%E1%BB%81-macOS%20%C2%B7%20Intel-5B3DF5?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-mac-x64.dmg) [![Tải về Windows](https://img.shields.io/badge/T%E1%BA%A3i%20v%E1%BB%81-Windows-B84E2E?style=for-the-badge)](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-win-x64.exe) [![Tải về Linux · AppImage](https://img.shields.io/badge/T%E1%BA%A3i%20v%E1%BB%81-Linux%20%C2%B7%20AppImage-0F7A4B?style=for-the-badge&logo=linux&logoColor=white)](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-linux-x86_64.AppImage) [![Tải về Ubuntu · deb](https://img.shields.io/badge/T%E1%BA%A3i%20v%E1%BB%81-Ubuntu%20%C2%B7%20deb-0F7A4B?style=for-the-badge&logo=ubuntu&logoColor=white)](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-linux-amd64.deb)

[![Version](https://img.shields.io/github/v/release/DinhVietKhoi/pair-browser?include_prereleases&color=5B3DF5&label=version)](https://github.com/DinhVietKhoi/pair-browser/releases) [![License](https://img.shields.io/badge/license-MIT-C13584)](LICENSE) · [English](README.md)

</div>

**Đừng ngồi tả cái nút cho AI nữa.** Bấm thẳng vào nút bị lỗi. AI nhận được React component, đúng file, đúng dòng, style và ảnh chụp. Bạn dán một lần, nó sửa code, còn bạn ngồi xem nó tự kiểm lại.

<div align="center">

<img src="assets/readme/demo-vi.gif" width="100%" alt="Nút thanh toán lòi ra khỏi khung. Bấm vào nút, bảng bên phải hiện CheckoutButton và src/CheckoutButton.jsx dòng 3, viết ghi chú, rồi nút về đúng chỗ trong tab của AI.">

<sub>App thật, chạy trên một trang bán hàng mẫu. Phần sửa code được dựng sẵn cho ngắn.</sub>

</div>

Dùng được với **Claude Code · Codex · Gemini CLI · VS Code · Cursor** và mọi agent có hỗ trợ MCP. Miễn phí, mã nguồn mở.

<table>
<tr><td width="50%"><img src="assets/readme/ctx-vi.png" width="100%" alt="Một cú bấm lấy được component, file và dòng, kích thước, màu, nhánh và ghi chú"></td><td width="50%"><img src="assets/readme/grid-vi.png" width="100%" alt="Bên trái là giỏ hàng của khách, bên phải là đơn hàng của Admin"></td></tr>
<tr><td width="50%"><img src="assets/readme/watch-vi.png" width="100%" alt="Con trỏ mang tên Claude trên nút thanh toán"></td><td width="50%"><img src="assets/readme/chk-vi.png" width="100%" alt="Lệnh check tìm ra chữ quá nhạt và chỉ đúng src/App.jsx dòng 5"></td></tr>
</table>

## Bắt đầu trong ba phút

1. **Tải về** bằng nút ở đầu trang rồi mở lên. Lần mở đầu bị chặn một lần, xem [Cài đặt](#cài-đặt).
2. Vào **Cài đặt > Agent**, bấm **Copy tin nhắn** rồi dán cho AI. Nó tự kết nối.
3. Chạy dev server, bấm **⌘⇧E** (Ctrl+Shift+E) rồi bấm vào chỗ bị sai.

## So với những thứ bạn đang dùng

### Khi làm việc với AI

| | **Pair Browser** | [Playwright MCP](https://github.com/microsoft/playwright-mcp) | [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) |
|---|:---:|:---:|:---:|
| Chỉ cho AI thấy chỗ sai | ✅ bấm ngay trên trang | ✅ vẽ lên ảnh chụp | ✅ ghi chú trong DevTools |
| Bấm là ra React component, file và dòng | ✅ ¹ | ➖ | ➖ |
| Soi sáng, tối, máy tính, điện thoại trong một lệnh | ✅ | 🔧 làm từng bước | 🔧 làm từng bước |
| Tự thử trang với dữ liệu rỗng, rất dài, bị lỗi | ✅ | 🔧 tự viết mock | 🔧 tự viết mock |
| Mặc định chỉ vào localhost, chặn cả chuyển hướng | ✅ | ❌ ² | 🔧 phải bật |
| Tự đăng nhập lại tài khoản test, có mã 2FA | ✅ | 🔧 lưu sẵn phiên | ➖ |
| Tự che token, không cần khai danh sách | ✅ | 🔧 phải khai trước | 🔧 phải bật, chỉ header |
| Chạy bộ test Playwright có sẵn, không sửa gì | ✅ Chromium | ➖ | ➖ |
| Firefox và WebKit | ❌ | ✅ | ❌ |
| Quay video | ❌ | ✅ | ✅ |
| Đo hiệu năng, chụp bộ nhớ | ❌ | ➖ | ✅ |

<sub>✅ có · 🔧 làm được nhưng phải cài đặt hoặc thêm bước · ❌ không · ➖ tài liệu của họ không nhắc tới. Đọc ngày 30/12/2026, tài liệu Playwright MCP 0.0.88 và Chrome DevTools MCP 1.17.0.</sub><br>
<sub>¹ Cần Vite và React 19 ở chế độ development. Nơi khác vẫn có phần tử, style và ảnh.</sub><br>
<sub>² Tài liệu của họ ghi danh sách cho phép không phải lớp bảo mật và không tác dụng với chuyển hướng.</sub>

### Khi dùng hằng ngày

| | **Pair Browser** | Chrome | Brave | Cốc Cốc |
|---|:---:|:---:|:---:|:---:|
| Bấm vào phần tử, ra dòng code cho AI | ✅ | ❌ | ❌ | ❌ |
| Nhánh git trên thanh địa chỉ | ✅ | ❌ | ❌ | ❌ |
| Hai tài khoản của một trang trong một cửa sổ | ✅ | ❌ | ✅ | ➖ |
| Số trang xem cạnh nhau | **9** | 2 | 2 | ➖ |
| Chặn quảng cáo, cả YouTube | ✅ | ❌ | ✅ | ✅ |
| RAM khi mở sáu tab ³ | **807 MB** | 1.451 MB | 957 MB | 1.791 MB |
| Extension | ❌ | ✅ | ✅ | ✅ |
| Netflix, Spotify | ❌ | ✅ | ✅ | ✅ |
| App điện thoại | ❌ | ✅ | ✅ | ✅ |

<sub>➖ không thấy nhắc tới trên trang chính thức.</sub><br>
<sub>³ Vòng 1 trong 4, vòng duy nhất đo đủ bốn trình duyệt. Vòng nào Pair cũng tốn ít hơn Brave. Đủ số liệu ở mục **RAM** bên dưới.</sub>

<img src="assets/readme/ram-vi.png" width="100%" alt="RAM khi mở sáu tab, tính bằng MB: Pair 388 lúc tab ngủ, 807 lúc chạy, Brave 957, Chrome 1.451, Cốc Cốc 1.791">

Cần xem Netflix hay dùng extension? Cứ giữ trình duyệt cũ cho mấy việc đó, còn làm việc thì mở Pair.

## Cài đặt

Tải thẳng: [macOS · chip Apple](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-mac-arm64.dmg) · [macOS · Intel](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-mac-x64.dmg) · [Windows](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-win-x64.exe) · [Linux · AppImage](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-linux-x86_64.AppImage) · [Ubuntu · deb](https://github.com/DinhVietKhoi/pair-browser/releases/download/v0.10.0/Pair-Browser-0.10.0-linux-amd64.deb). Bản cũ nằm ở [Releases](https://github.com/DinhVietKhoi/pair-browser/releases).

Bản cài chưa ký với Apple và Microsoft nên lần đầu mở sẽ bị chặn. Chỉ phải làm một lần, các bản sau cập nhật ngay trong app.

- **macOS báo "Apple could not verify…"**: vào **System Settings > Privacy & Security**, kéo xuống mục Security, bấm **Open Anyway**.
- **macOS báo "is damaged"**: bấm Cancel, rồi chạy `xattr -dr com.apple.quarantine "/Applications/Pair Browser.app"` trong terminal. Lệnh này gỡ dấu "tải từ internet".
- **Windows SmartScreen**: bấm **More info** rồi **Run anyway**.
- **macOS hỏi quyền đọc Desktop hay Documents**: chỉ hỏi sau khi bạn bấm **Hiện tên nhánh** hoặc mở kết quả test, vì project nằm trong thư mục đó. Cập nhật xong sẽ hỏi lại vì app chưa ký.
- **Linux AppImage**: `chmod +x` file đó rồi mở.

Chạy từ mã nguồn (Node 22 trở lên): `npm install` rồi `npm start`. Bản này để dữ liệu ở `pair-browser-dev`, cạnh thư mục của bản đã cài, nên mở được cùng lúc cả hai. Cửa sổ có tên “Pair Browser (dev)”, và đọc `config.mjs` của bản đã cài khi chưa có file riêng. Tới 0.9.0 nó dùng chung thư mục `pair-browser` với bản đã cài: muốn dùng tiếp dữ liệu đó thì tắt bản đã cài rồi chạy với `PAIR_HOME` trỏ tới thư mục đó. Agent từng kết nối với bản chạy từ mã nguồn cần kết nối lại, tên mới là `pair-browser-dev` (trừ khi đặt `PAIR_HOME`).

## Những gì nó không làm

- Không có extension, passkey, và không xem được video DRM (Netflix, Spotify).
- Danh sách trang nguy hiểm nhỏ hơn Google Safe Browsing mà Chrome dùng.
- Cập nhật chờ bạn bấm: app hiện nút **Update**, tự tải bản mới, kiểm tra file rồi mở lại. Nên bấm sớm, vì bản vá bảo mật của Chromium chỉ có trong bản mới. Riêng bản `.deb` thì mở trang tải. App hỏi GitHub 2 lần mỗi ngày, tắt bằng `checkUpdates: false`.
- Bản Windows chưa được chạy thử bằng tay.
- `file:line` cần Vite dev server ở localhost và React 19 chế độ development. Nơi khác vẫn có phần tử, style và ảnh.
- Không tự đẩy tin nhắn vào agent được. Nút Send copy sẵn câu nhắn để bạn dán.
- Không thay lần kiểm tra cuối trên browser mà người dùng thật đang xài.

## Tất cả những gì nó làm được

<details>
<summary><b>Cho lập trình web</b></summary>

- **Profile**: mở một trang bằng nhiều tài khoản cùng lúc, mỗi profile giữ đăng nhập riêng. Đặt tên và màu cho từng profile, xem profile đang dùng tài khoản Google nào, và chuyển qua lại: tab gom nhóm theo profile, nhóm đang dùng thì mở ra. Pair Browser chỉ hỏi Google tên và ảnh tài khoản khi profile đó đã đăng nhập Google.
- **Lưới**: xem các tab cạnh nhau, mỗi trang 9 tab (⌘⇧G), hoặc một trang ở cỡ desktop, tablet, điện thoại.
- **Lệnh**: gõ `>` ở thanh địa chỉ để mở trang bằng profile khác, sang environment khác, làm chậm mạng, ngắt mạng, đổi light / dark.
- **Request** liệt kê request GraphQL và REST kèm dữ liệu gửi đi, nhận về. Bấm một nút là giả được response lỗi, rỗng hoặc chậm, hoặc copy thành cURL.
- **Lưu trữ** xem và sửa cookie, local storage, session storage. Agent không có tool cho phần này.
- **Component React**: React DevTools chính thức (component và profiler) của trang, mở ở cửa sổ riêng. Lúc mở, trang tải lại một lần.
- **Ghi các bước**: làm một lần, sau đó chạy lại hoặc đưa các bước cho agent. Ô mật khẩu, thẻ, mã OTP và API key được bỏ qua khi trang có đánh dấu hoặc đặt tên rõ; nên xem lại các bước trước khi gửi.
- **Vẽ lên ảnh chụp** (⌘⇧S): khung, mũi tên, số, che chỗ riêng tư, rồi gửi, copy hoặc lưu.
- JSON hiện dạng cây.

</details>

<details>
<summary><b>Dùng hằng ngày</b></summary>

- **Tiếng Việt và tiếng Anh**, theo ngôn ngữ của máy. Đổi trong **Cài đặt > Chung > Ngôn ngữ**.
- **Công cụ** trên thanh công cụ gom lưới, chặn quảng cáo, hình trong hình, bảng bên phải và nhiều thứ khác, mỗi món có một dòng giải thích. Ghim món hay dùng thì icon của nó hiện sẵn trên thanh công cụ.
- **Chặn quảng cáo** là công tắc trong Công cụ, chặn cả quảng cáo YouTube, bằng bộ lọc mã nguồn mở của Ghostery. Trang dev của bạn thì không đụng tới.
- **Mật khẩu đã lưu** được mã hoá bằng keychain của máy, tự điền sau lần bấm hoặc gõ phím đầu tiên trên trang, nhập được từ file CSV của browser khác. Agent không lấy được.
- **Trang nguy hiểm** có trong danh sách lừa đảo / mã độc công khai thì bị chặn trước khi tải.
- **Tab nền tự ngủ** sau 10 phút để trả lại RAM. Tab đang phát tiếng, dùng camera, có thứ bạn đang gõ hoặc tick dở, hay có hỏi trước khi rời trang thì không ngủ.
- Mở lại app là có lại các tab cũ, chỉ tải tab đang xem.
- **Ghim tab**, và **tab set**: lưu các tab đang mở dưới một tên, sau này mở lại cả nhóm. Bấm chuột phải vào tab để xem thêm.
- **Tách tab ra cửa sổ riêng**: kéo tab ra khỏi thanh tab là thành một cửa sổ mới, thả lên thanh tab của cửa sổ khác là gộp vào. Kéo chip của một profile thì cả nhóm tab đi theo. Trang không tải lại. Bấm chuột phải vào tab hoặc chip, hay gõ `>`, để làm bằng bàn phím. Đóng cửa sổ là đóng các tab trong đó, ⌘⇧T mở lại cả cửa sổ; mở lại app thì đủ mọi cửa sổ. Tab của agent giữ nguyên chỗ. Trên Linux dùng Wayland, chương trình không biết con trỏ đang ở đâu trên màn hình nên không kéo tách được và không nhớ vị trí cửa sổ: dùng menu.
- **Dịch chữ đang bôi đen**: bôi đen xong có một nút nhỏ cạnh đó; bấm nút, chuột phải hoặc gõ `>` thì bản dịch hiện ngay cạnh chữ, kèm ngôn ngữ nguồn, nút Copy và nút mở Google Dịch. Chưa bấm thì không gửi gì; bấm thì chỉ gửi đúng đoạn đã chọn, tối đa 5.000 ký tự, không kèm cookie hay địa chỉ trang. Phần dịch dùng một địa chỉ miễn phí của Google không có tài liệu hay cam kết; nếu nó ngừng trả lời, khung sẽ báo lỗi và vẫn mở được Google Dịch. Nút không hiện trong ô nhập, tab của agent hay chữ nằm trong frame, và tắt được trong Cài đặt. Bấm vào thanh địa chỉ thì chọn hết địa chỉ.
- **Đồng bộ** bookmark, bộ tab, environment và tên profile giữa các máy qua một thư mục trong iCloud, Google Drive, Dropbox hay OneDrive của chính bạn. Không cần tài khoản, không có server. Mật khẩu, phiên đăng nhập và lịch sử không được đồng bộ, còn file trong thư mục đó thì không mã hoá.
- **Ô địa chỉ**: gõ `@yt mèo` để tìm trên YouTube (còn có `@gh`, `@maps`, `@img`, `@wiki`, `@npm`, `@mdn`, `@so`), gõ `12*3.5` là ra kết quả, gõ `>` để thấy mọi lệnh: đổi máy tìm kiếm, tốc độ video, lưu PDF, copy link bỏ phần theo dõi, đóng tab trùng.
- **Chế độ đọc** chỉ giữ lại bài viết. **Dịch bằng Google** mở bản dịch; địa chỉ trang được gửi cho Google nên không dùng được ở profile private và trang dev.
- Kéo thả tab, tab private, lịch sử (⌘Y), file đã tải (⌘J), bookmark có thanh riêng dưới ô địa chỉ (⇧⌘B để ẩn hiện; nhập được từ Chrome, Brave, Cốc Cốc, Edge), tìm trong trang, picture in picture, chụp cả trang, lấy mã màu, xoá dữ liệu từng trang, hỏi quyền camera / micro / vị trí, pop-up chỉ mở khi bạn bấm.
- Vào trang thường thì panel dev tự ẩn và app không ghi lại gì.

</details>

<details>
<summary><b>RAM</b></summary>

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

</details>

<details>
<summary><b>Kết nối agent</b></summary>

Mở **Cài đặt > Agent** (⌘,), bấm **Copy tin nhắn** rồi dán vào chat của agent, nó tự kết nối. Muốn tự làm thì cũng ở trang đó có sẵn lệnh cho Claude Code, Codex, Gemini CLI, VS Code, và cấu hình cho Cursor hay agent khác chạy được MCP server trên máy.

Chỉ làm một lần. Từ đó:

- Agent vừa mở phiên là hiện trên thanh công cụ, kèm thư mục nó đang làm.
- App đang tắt thì agent tự mở ở lần gọi đầu tiên.
- Agent nào cũng nhận cùng một bộ quy tắc làm việc qua MCP, bạn không phải tự viết. Agent nào bỏ qua thì bấm **Copy quy tắc** rồi dán vào `AGENTS.md` hoặc file rule của nó.

</details>

<details>
<summary><b>Cách dùng</b></summary>

1. Bật dev server rồi chọn nó ở màn mở đầu.
2. Bấm **⌘⇧E**, chọn phần tử, ghi cần đổi gì, bấm **Gửi**.
3. Dán vào agent. Nút Send đã copy sẵn câu nhắn để agent đọc ghi chú của bạn.

Phím tắt, danh sách tool, bảo mật và cách tìm số dòng: xem [README tiếng Anh](README.md).

</details>

<details>
<summary><b>Test chạy nền</b></summary>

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

</details>

<details>
<summary><b>Cấu hình</b></summary>

Chưa cấu hình thì agent chỉ mở được localhost. Muốn cho thêm host, chặn production, đăng nhập bằng tài khoản test hay hiện tiến độ test thì copy [`config.example.mjs`](config.example.mjs) vào:

- macOS: `~/Library/Application Support/pair-browser/config.mjs`
- Windows: `%APPDATA%\pair-browser\config.mjs`
- Linux: `~/.config/pair-browser/config.mjs`

`projects` khai cách đăng nhập riêng cho từng site, có cả mã 2FA. Hết phiên thì lần mở trang kế tiếp tự đăng nhập lại. Kịch bản lưu trong thư mục `flows` cạnh `config.mjs`, mỗi dự án một thư mục.

File này chạy như code bên trong app, nên chỉ để code bạn tin. Nó nằm ngoài repo, nhờ vậy host và tài khoản của bạn không lọt vào git.

</details>

<details>
<summary><b>Test của repo</b></summary>

```sh
npm test
```

Test mở app không hiện cửa sổ và điều khiển qua MCP server. `test/window.test.mjs` còn soi ảnh của cửa sổ thật, `test/drag.test.mjs` kéo thả bằng chuột thật. Cả hai chỉ chạy trên Linux với `PAIR_SCREEN=1`, trong màn hình ảo; bài kéo thả cần thêm `xdotool`. Kéo chuột thật trên macOS và Windows chưa được test tự động.

</details>

---

Nếu nó giúp bạn khỏi phải gõ “không phải, nút kia cơ” một lần, cho xin một ⭐. Gặp lỗi thì [báo ở đây](https://github.com/DinhVietKhoi/pair-browser/issues).

## Giấy phép

[MIT](LICENSE)
