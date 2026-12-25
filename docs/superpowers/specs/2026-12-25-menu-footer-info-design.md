# Main menu footer information: design

Approach and layout approved 2026-12-25. The popup text below is new and awaits review.
Issue: https://github.com/nguyenviettung7691/park-core/issues/131

## Intent

Visitors to the public site can find out what they may reuse, what the app does with their data, how
it is protected, and that it is not real driving instruction. The information stays out of the way.

## Design

**Footer**, main menu only:

```
 Lái tự do không mở khóa bài học.
 ──────────────────────────────────────────────
 ⚖ Giấy phép   ⚠ Miễn trừ trách nhiệm   🛡 Bảo mật
 👁 Quyền riêng tư   ⓘ Về ứng dụng   GitHub ↗
```

- Small, muted line icons in the menu's style, each with a short visible label.
- The first five open a popup. GitHub is a link to the repository.
- The line "Bài học đang ở giai đoạn thử nghiệm; …" (`menuNotice`) leaves the menu footer and becomes
  the highlighted notice at the top of **Miễn trừ trách nhiệm**. The free-drive line stays.
- The same line also appears in Help and in the first-run tutorial. It stays there (our call), because
  learners meet it there before driving.

**Popup**
- The app's shared popup frame, with a title and headed sections.
- Opens at the top with the title focused. Escape or the close button returns to the menu, with focus
  back on the item that opened it.
- Every external link opens in a new tab, says so to screen readers, and sends no referrer.
- The text is part of the app, so it works offline. Vietnamese only, like the app.

## Popup text

`{…}` marks a value or label taken from the app. Links are shown as `[text](address)`.

### Giấy phép
- **Mã nguồn, giao diện và tài liệu — MIT**
  Gồm mã ứng dụng, thiết kế giao diện, biểu tượng, hình minh họa trong giao diện, công cụ và tài liệu.
  Bạn được dùng, sửa và chia sẻ, kể cả cho mục đích thương mại, nếu giữ lại thông báo bản quyền và giấy phép.
  [Xem giấy phép MIT](https://github.com/nguyenviettung7691/park-core/blob/main/LICENSE)
- **Mô hình 3D, bản đồ và hình ảnh của chúng — CC BY-NC 4.0**
  Gồm mô hình xe, bản đồ, tệp thiết kế 3D và ảnh chụp thể hiện các mô hình đó.
  Bạn được chia sẻ và chỉnh sửa cho mục đích phi thương mại, nếu ghi nguồn “Park-Core contributors”, kèm liên kết giấy phép và nêu rõ thay đổi.
  [Xem phạm vi áp dụng](https://github.com/nguyenviettung7691/park-core/blob/main/public/assets/LICENSE) · [Xem giấy phép CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
- **Phông chữ — SIL Open Font License 1.1**
  Inter, JetBrains Mono và Plus Jakarta Sans, thuộc bản quyền của các nhóm tác giả tương ứng.
  [Xem giấy phép phông chữ](https://github.com/nguyenviettung7691/park-core/tree/main/public/fonts)
- **Thư viện bên thứ ba — MIT**
  - three.js — © 2010–2026 three.js authors. [Giấy phép](https://github.com/mrdoob/three.js/blob/dev/LICENSE)
  - cannon-es — © 2015 cannon.js Authors. [Giấy phép](https://github.com/pmndrs/cannon-es/blob/master/LICENSE)
  - Workbox — © 2018 Google LLC. [Giấy phép](https://github.com/GoogleChrome/workbox/blob/v7/LICENSE)
- **Lưu ý**
  Đây là bản tóm tắt. Nội dung đầy đủ trong các tệp giấy phép mới có giá trị áp dụng.

### Miễn trừ trách nhiệm
- Highlighted: {menuNotice}
- **Chỉ để luyện tập và mô phỏng**
  Park-Core giúp bạn làm quen với các thao tác đỗ xe trong môi trường mô phỏng. Ứng dụng không thay thế việc học lái với giáo viên, luật giao thông hay hướng dẫn của nhà sản xuất xe.
- **Không phải tiêu chuẩn lái xe thực tế**
  Kích thước, phản ứng của xe, khoảng cách, cảm biến, camera và kết quả chấm điểm đều là mô phỏng và có thể khác thực tế. Đừng dùng chúng làm chuẩn khi lái xe thật.
- **Giới hạn trách nhiệm**
  Ứng dụng được cung cấp “nguyên trạng”, không kèm bảo đảm nào. Trong phạm vi pháp luật cho phép, những người đóng góp cho Park-Core không chịu trách nhiệm về tai nạn, thiệt hại, vi phạm hoặc vấn đề nào phát sinh ngoài đời thực từ việc sử dụng ứng dụng.
- **Khi lái xe thật**
  Luôn tự quan sát, tuân thủ luật giao thông và chịu trách nhiệm về quyết định của mình. Không sử dụng ứng dụng khi đang lái xe.

### Bảo mật
- **Khi bạn dùng ứng dụng**
  - Kết nối tới trang web được mã hóa bằng HTTPS.
  - Không có tài khoản hay mật khẩu, nên không có thông tin đăng nhập để bị lộ.
  - Mã, phông chữ và mô hình đều được tải từ chính trang này. Ứng dụng không chạy quảng cáo hay mã tải từ trang khác.
  - Dữ liệu đã lưu được kiểm tra trước khi dùng. Dữ liệu không đọc được sẽ không được dùng.
- **Khi phát triển và phát hành**
  - Mã nguồn công khai để ai cũng có thể xem.
  - GitHub tự động quét mã để tìm lỗi bảo mật, tìm khóa bí mật bị lộ và báo thư viện có lỗ hổng.
  - Mỗi phiên bản phải qua kiểm thử tự động trước khi được đưa lên trang.
- **Báo lỗi bảo mật**
  Không biện pháp nào an toàn tuyệt đối. Nếu phát hiện lỗ hổng, hãy báo riêng qua GitHub thay vì đăng công khai (cần tài khoản GitHub).
  [Báo lỗi bảo mật](https://github.com/nguyenviettung7691/park-core/security/advisories/new)

### Quyền riêng tư
- **Ứng dụng không thu thập dữ liệu của bạn**
  Không tài khoản, không cookie, không quảng cáo, không công cụ theo dõi hay phân tích. Ứng dụng không gửi dữ liệu luyện tập của bạn đi đâu.
- **Những gì được lưu trong trình duyệt này**
  - Tiến độ bài học, xe, bản đồ và điều kiện lái đã chọn.
  - Cài đặt góc nhìn, âm thanh, đồ họa và điều khiển.
  - Hiệu chuẩn tay cầm hoặc vô lăng, kèm tên thiết bị do trình duyệt cung cấp.
  - Lịch sử lượt lái: thời gian, bài học, xe và kết quả.
  - Việc bạn đã xem phần làm quen, và các tệp ứng dụng để dùng khi không có mạng.
- **Cách xóa dữ liệu**
  Để xóa lịch sử lái, mở “{openHistory}” rồi chọn “{historyReset}”. Để xóa tất cả, hãy xóa dữ liệu của trang này trong cài đặt trình duyệt. Dữ liệu đã xóa không thể khôi phục.
- **Dịch vụ lưu trữ trang web**
  Trang web đặt trên GitHub Pages. GitHub ghi lại địa chỉ IP của người truy cập vì mục đích bảo mật. Các liên kết ra ngoài theo chính sách riêng của trang đó.
  [GitHub Pages thu thập gì](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection) · [Chính sách quyền riêng tư của GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)

### Về ứng dụng
- **Phiên bản**
  Phiên bản {package version}, bản dựng {first 7 characters of the commit}, linking to that commit.
  A build made outside GitHub says "Phiên bản {package version}, bản dựng cục bộ" with no link.
- **Lưu trữ và phát hành**
  Trang web tĩnh trên GitHub Pages, không có máy chủ ứng dụng riêng. GitHub Actions kiểm thử và phát hành tự động mỗi khi nhánh main thay đổi.
- **Công nghệ**
  TypeScript, Vite, three.js cho đồ họa 3D (WebGL 2), cannon-es cho vật lý, Gamepad API cho tay cầm và vô lăng.
- **Dùng khi không có mạng**
  Sau khi các tệp được lưu xong, ứng dụng chạy được khi không có mạng và có thể cài đặt trên trình duyệt hỗ trợ.
- **Góp ý và báo lỗi**
  [Mở trang góp ý trên GitHub](https://github.com/nguyenviettung7691/park-core/issues)

## Approaches

- **One shared popup, five topics (chosen).** Reuses the popup frame, focus handling and offline
  support. Slightly more text in the app bundle.
- **Separate web pages.** Linkable, but they leave the app and need their own styling and offline handling.
- **Text that expands inside the footer.** Least code, but crowds the menu, against the ticket's aim.

## Non-goals and constraints

- No new protections: the popup states only what exists. The site has no Content-Security-Policy;
  adding one is separate work.
- The disclaimer is plain wording, not reviewed by a lawyer.
- No English version, no entry in Help or the pause menu, no new dependencies.
- If a stated fact changes (hosting, storage, analytics, licences), the text must change with it.

## Other open work

- **#129 (user guide)** also edits the menu, `popup-frame.ts` and `style.css`. We use the same line for
  keyboard focus on links and place our styles apart from its styles. Whichever merges second needs
  `npm run guide:check`, and a mention of the footer in guide chapter 3.
- **#127 (documents)** moves licence details for pictures into `docs/images/LICENSE`. The addresses
  used here stay valid.
- **#130 and the outdoor maps (#117)** do not affect this text.

## Left to the builder

Icon drawings, spacing, and class names.
