# Dùng ngoại tuyến và cài ứng dụng

Park-Core tự lưu vào máy bạn ở lần mở đầu tiên. Từ đó, bạn lái được cả khi mất mạng.

## Chuẩn bị để lái không cần mạng

Bạn chỉ làm việc này một lần, khi còn mạng.

1. Mở Park-Core và ở lại màn hình chính.
2. Chờ tới khi dòng {ui:offlineReady} hiện ra ở góc trên bên phải. Nếu chờ lâu mà chưa thấy, tải lại trang.
3. Lần sau, mở đúng địa chỉ đó bằng cùng trình duyệt. Không có mạng vẫn lái được.

Tài liệu này cũng được lưu cùng. Khi mất mạng, bạn vẫn mở được bằng nút {ui:guideVi} ở đầu màn hình chính.

> Đừng dùng cửa sổ ẩn danh. Khi bạn đóng cửa sổ đó, trình duyệt xóa hết những gì đã lưu.

## Cài như một ứng dụng

Sau khi cài, Park-Core có biểu tượng riêng trên máy và mở trong cửa sổ riêng.

1. Trên màn hình chính, nhấn {ui:installApp} ở phía trên.
2. Đồng ý trong hộp thoại của trình duyệt.
3. Lần sau, mở Park-Core từ biểu tượng vừa có.

Nút này chỉ hiện khi trình duyệt cho phép cài. Không thấy nút? Có thể bạn đã cài rồi, hoặc trình duyệt không hỗ trợ. Bạn vẫn lái bình thường trong trình duyệt.

## Cập nhật bản mới

Khi có mạng, Park-Core tự tìm bản mới mỗi lần màn hình chính mở ra và không ngắt chuyến lái của bạn. Góc trên bên phải của màn hình chính cho biết việc này đến đâu.

{shot:update-ready | Góc trên bên phải của màn hình chính khi đã có bản mới.}

1. Nếu việc tìm mất một lúc, bạn thấy dòng {ui:updateChecking} cùng một vạch sáng chuyển động.
2. Có bản mới thì dòng đó đổi thành {ui:updateFetching} Bạn không cần chờ, cứ lái như thường.
3. Tải xong, bạn thấy dòng {ui:updateAvailable} Nhấn {ui:updateNow} ngay bên cạnh. Trang tự tải lại, tiến độ và cài đặt của bạn vẫn còn.

Dòng nhỏ dưới {ui:offlineReady} là phiên bản và bản dựng bạn đang dùng. Khi báo lỗi, hãy ghi kèm dòng này.

## Dữ liệu của bạn nằm ở đâu

Mọi thứ được lưu ngay trong trình duyệt này, không gửi đi đâu. Đổi máy hoặc đổi trình duyệt là bắt đầu lại từ đầu.

| Dữ liệu | Muốn đặt lại |
|---|---|
| Lịch sử lượt lái | {ui:openHistory}, {ui:historyReset}, rồi {ui:confirmHistoryReset} |
| Phần làm quen | {ui:help}, {ui:tutorialRecordReset}, rồi {ui:tutorialRecordConfirm} |
| Vị trí ghế | {ui:settingsTitle}, {ui:resetSeat} |
| Vị trí gương | {ui:settingsTitle}, {ui:resetMirrors} |
| Thiết lập tay cầm, vô lăng | {ui:settingsTitle}, mục {ui:inputTab}, {ui:calibrate}. Lần lưu mới thay lần cũ |
| Bài đã hoàn thành | Không có nút riêng, xem bên dưới |

Muốn xóa sạch tất cả, kể cả các bài đã hoàn thành:

1. Mở phần cài đặt của trình duyệt và tìm dữ liệu trang web.
2. Xóa dữ liệu của trang Park-Core.
3. Mở lại Park-Core khi có mạng, vì bản lưu để lái không cần mạng cũng đã bị xóa.
