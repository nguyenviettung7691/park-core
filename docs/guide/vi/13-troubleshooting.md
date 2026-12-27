# Khi gặp trục trặc

Tìm dòng thông báo bạn thấy trong các bảng dưới đây. Phần lớn trục trặc chỉ cần một hai bước là xong.

## Hình ảnh và âm thanh

Trừ hai dòng cuối, các thông báo này hiện trong một bảng thay cho màn hình lái. Dòng cuối hiện trong bảng tạm dừng hoặc bảng kết quả.

| Thông báo | Nghĩa là | Bạn làm gì |
|---|---|---|
| {ui:webglUnsupported} | Trình duyệt không vẽ được hình 3D | Cập nhật Chrome hoặc Edge, bật tăng tốc phần cứng trong cài đặt trình duyệt rồi mở lại. Vẫn không được thì cần một máy khác |
| {ui:webglContextLost} | Card đồ họa vừa ngắt giữa chừng | Nhấn {ui:reload}. Nếu lặp lại, đóng bớt thẻ và chọn {ui:graphicsPresetPerformance} theo [chương 11](11-settings.md) |
| {ui:runtimeError} | Phần mô phỏng gặp lỗi | Nhấn {ui:retry} nếu có. Nếu không, nhấn {ui:closePreview}, tải lại trang rồi vào lại |
| {ui:rendererFailed} | Phần vẽ hình không khởi động được | Nhấn {ui:retry}. Vẫn lỗi thì đóng hẳn trình duyệt rồi mở lại |
| {ui:physicsStartFailed} | Xe chưa đứng yên được lúc bắt đầu | Nhấn {ui:retry} |
| {ui:assetLoadFailed} | Chưa tải được dữ liệu. Có lúc thông báo nói rõ là mẫu xe hoặc môi trường | Kiểm tra mạng rồi nhấn {ui:retry} |
| {ui:audioUnavailable} | Trình duyệt không phát được tiếng. Bạn vẫn lái được | Kiểm tra loa hoặc tai nghe, rồi tải lại trang |
| {ui:graphicsOfferTitle} | Hình bị giật nhiều giây trong lượt vừa rồi | Nhấn {ui:graphicsOfferAccept} để hình mượt hơn từ lượt sau, hoặc {ui:graphicsOfferDecline}. Xem [chương 11](11-settings.md) |

## Bàn phím, tay cầm và vô lăng

Khi mất điều khiển lúc đang lái, Park-Core tự tạm dừng. Xử lý xong, nhấn {ui:resumeLesson} hoặc {ui:resumePreview}. Ô chọn thiết bị và nút {ui:calibrate} có ngay trong bảng tạm dừng.

| Thông báo | Nghĩa là | Bạn làm gì |
|---|---|---|
| {ui:keyboardFocusLost} | Bạn vừa nhấp hoặc chuyển ra ngoài màn hình lái | Nhấn nút lái tiếp trong bảng tạm dừng |
| {ui:pointerLockDenied} | Trình duyệt chưa cho dùng chuột để nhìn quanh | Chờ một hai giây rồi nhấn nút lái tiếp lần nữa |
| {ui:keysNotReleased} | Bạn còn giữ một phím lái | Nhả hết phím, rồi nhấn nút lái tiếp |
| {ui:pedalsNotReleased} | Ga hoặc phanh còn bị nhấn | Nhả hết. Nếu vẫn báo khi đã nhả, nhấn {ui:calibrate} và ghi lại |
| {ui:controllerDisconnected} | Thiết bị bị rút ra hoặc hết pin | Cắm lại, nhấn một nút trên thiết bị, chọn lại ở ô {ui:device}, rồi nhấn {ui:verifySavedCalibration} |
| {ui:controllerReplaced} | Máy nhận ra một thiết bị khác | Chọn đúng thiết bị ở ô {ui:device}, rồi nhấn {ui:verifySavedCalibration}. Thiết bị mới thì nhấn {ui:calibrate} |
| {ui:controllerUnavailable} | Trình duyệt không cho đọc thiết bị | Mở Park-Core bằng Chrome hoặc Edge bản mới, hoặc đổi {ui:inputSource} về {ui:keyboard} |
| {ui:controllerNeedsSetup} | Thiết bị chưa được thiết lập, hoặc chưa được xác nhận sau khi mở lại trang | Nhấn {ui:verifySavedCalibration} nếu có nút này. Nếu không, thiết lập theo [chương 4](04-controls.md) |
| {ui:controllerControlsMissing} | Thiết bị có ít nút hơn lúc thiết lập | Nhấn {ui:calibrate} và thiết lập lại |
| {ui:controllerInvalid} | Thiết bị gửi tín hiệu sai | Rút ra, cắm lại, rồi nhấn {ui:calibrate} và thiết lập lại |
| {ui:invalidCalibration} | Các vị trí đã ghi không khớp nhau | Trong bảng thiết lập, nhấn {ui:restartCalibration} và ghi lại từng vị trí |
| {ui:lookButtonsNotice} | Thiết bị chưa có nút nào để nhìn quanh. Thông báo này hiện trên màn hình chính và trong phần cài đặt | Dùng chuột để nhìn quanh, hoặc nhấn {ui:calibrate} và gán các nút đó. Từ bài 5, nhìn thiếu trước khi lùi là trượt |

## Lưu dữ liệu

Khi đang lái, thông báo hiện giữa màn hình. Trên màn hình chính, thông báo nằm phía trên mục {ui:setupLabel}, và cũng có ở cuối {ui:settingsTitle}. Riêng hai dòng về lịch sử nằm ở bảng kết quả và {ui:openHistory}.

| Thông báo | Nghĩa là | Bạn làm gì |
|---|---|---|
| {ui:sessionOnlyNotice} | Trình duyệt không cho lưu. Đóng trang là mất | Thoát cửa sổ ẩn danh, cho phép trang lưu dữ liệu trong cài đặt trình duyệt, hoặc giải phóng ổ đĩa. Sau đó tải lại trang |
| {ui:sessionOnlyRecord} | Mục ghi ở đầu dòng chưa lưu được | Làm như dòng trên |
| {ui:unreadableRecord} | Một mục đã lưu bị hỏng. Tên mục ghi ở đầu dòng | Nhấn {ui:requestResetRecord} cạnh mục đó, rồi {ui:confirmResetRecord}. Chỉ mục đó bị xóa. Mục là {ui:tutorialRecord}? Mở {ui:help}, nhấn {ui:tutorialRecordReset}, rồi {ui:tutorialRecordConfirm} |
| {ui:resetRequiredNotice} | Bạn vừa đổi một mục đang bị hỏng, nên chưa lưu được | Mở {ui:settingsTitle}, kéo xuống cuối, rồi làm như dòng trên |
| {ui:historySessionOnly} | Lượt vừa rồi không lưu được vào lịch sử | Làm như dòng đầu của bảng này |
| {ui:historyResetRequired} | Lịch sử bị hỏng | Mở {ui:openHistory}, nhấn {ui:historyReset}, rồi {ui:confirmHistoryReset} |

> Mục bị hỏng là {ui:progressRecord}? Đặt lại mục này thì bạn học lại từ bài 1.
