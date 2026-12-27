# Kết quả và lịch sử

Mỗi lượt lái bài học kết thúc bằng một bảng kết quả. Bạn biết ngay mình đã đạt chưa và nên làm gì tiếp.

## Khi bạn đạt

Bảng {ui:successTitle} hiện ra khoảng hai giây sau khi bạn cố định xe trong ô.

{shot:recap-success | Bảng kết quả khi hoàn thành bài 1.}

1. Nhấn {ui:continue} để về màn hình chính. Bài tiếp theo đã được chọn sẵn.
2. Muốn tập lại cho quen tay, nhấn {ui:retryLesson}.

## Xem chi tiết lượt lái

Nhấn {ui:metricDetails} để mở các số đo của lượt vừa rồi. Vài dòng cần giải thích:

- {ui:historyClosestClearance}: do cảm biến đo, nên không tính hai bên hông.
- {ui:historyNearMisses}: người hoặc xe phải phanh vì bạn.
- {ui:historyAids}: camera 360°, camera lùi, quỹ đạo, góc nhìn ngoài xe hoặc trợ giúp mà bạn đã mở.
- {ui:historyObservation}: từng lần xuất phát, bật xi-nhan và lùi, bạn đã nhìn đủ những chỗ nào.

## Khi bạn chưa đạt

Lượt lái dừng ngay khi có lỗi. Các bài đã mở vẫn mở, và bạn thử lại bao nhiêu lần cũng được.

{shot:recap-fail | Lượt lái bài 1 dừng vì bánh xe leo qua cục chặn.}

1. Đọc lý do trong khung đỏ và lời khuyên ở ô {ui:practiceLabel}.
2. Nhấn {ui:retryLesson} để lái lại từ đầu bài.

## Bảy lý do chưa đạt

Tìm lý do bạn gặp, rồi xem nên làm gì ở lần sau.

- {fail:collision}. Xe chạm người, xe khác, tường, cột hoặc vật cản. Hãy đi chậm và nhìn gương, vì cảm biến không báo hai bên hông.
- {fail:curb-contact}. Bánh xe leo lên lề hoặc thân xe đè lên lề. Lốp mới chạm mép lề thì chỉ bị nhắc: khi thấy {ui:curbTouchWarning}, dừng lại rồi đánh lái ra xa lề.
- {fail:out-of-bounds}. Một góc xe ra ngoài khu vực của bài. Khu vực này không được vẽ trên màn hình, nên hãy đi gần đường vẽ trong hình của bài ở [chương 8](08-lessons.md).
- {fail:tipped}. Xe nghiêng quá 30 độ. Hãy đi chậm và tránh để bánh xe leo lên lề.
- {fail:speed-envelope}. Xe chạy trên 15 km/h quá một giây. Hãy để xe tự lăn. Nếu cần ga, chỉ nhấn từng nhịp ngắn.
- {fail:wheel-stop-mounted}. Bánh xe leo qua cục chặn ở cuối ô. Đừng nhấn ga ở đó, hãy để xe tự lăn tới khi dừng.
- {fail:missed-observation}. Từ bài 5, bạn lùi khi nhìn chưa đủ hoặc đã nhìn quá lâu. Tên các chỗ còn thiếu ghi ngay sau lý do. Hãy nhìn đủ bốn chỗ rồi lùi ngay, theo [chương 8](08-lessons.md).

## Lịch sử lượt lái

Park-Core giữ lại các lượt đạt và chưa đạt, để bạn thấy mình tiến bộ. Lái tự do và những lượt bỏ dở không được ghi.

{shot:history | Lịch sử lượt lái, lượt mới nhất ở trên cùng.}

1. Trên màn hình chính, nhấn {ui:openHistory}.
2. Nhấn vào một lượt để xem chi tiết. Nhấn {ui:backToHistory} để trở ra.
3. Muốn xem các lượt cũ hơn, kéo xuống và nhấn {ui:showMoreHistory}.
4. Muốn xóa hết, nhấn {ui:historyReset}, rồi {ui:confirmHistoryReset}. Lịch sử đã xóa thì không lấy lại được, nhưng các bài bạn đã hoàn thành vẫn còn.
