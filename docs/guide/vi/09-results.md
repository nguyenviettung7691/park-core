# Kết quả và lịch sử

Mỗi lượt lái bài học kết thúc bằng một bảng kết quả. Bạn biết ngay mình đã đạt chưa và nên làm gì tiếp.

## Khi bạn đạt

Bảng {ui:successTitle} hiện ra khoảng hai giây sau khi bạn cố định xe trong ô.

{shot:recap-success | Bảng kết quả khi hoàn thành bài 1.}

1. Nhấn {ui:continue} để về màn hình chính. Bài tiếp theo đã được chọn sẵn.
2. Muốn tập lại cho quen tay, nhấn {ui:retryLesson}.

## Xem lại đường xe đã đi

Bên trái bảng kết quả là lượt lái của bạn nhìn từ trên xuống. Nét liền tím là lúc xe tiến, nét đứt hồng là lúc xe lùi. Các khối tím là xe khác, tường, cột hoặc lề đường.

{shot:attempt-path | Bài 8 với một lần tiến lên sửa lại, rồi lùi vào ô.}

1. **Chỗ xe bắt đầu.** Lúc đó đầu xe hướng lên trên trong hình.
2. **Ô đỗ.** Khung màu xanh lá.
3. **Chỗ dừng.** Mỗi chấm trắng là một lần xe dừng giữa đường.
4. **Khoảng cách gần nhất.** Hình thoi xanh dương là chỗ cảm biến đo được vật ở gần xe nhất. Khi bạn chưa đạt, hình có dấu X đỏ ở chỗ có lỗi thay cho dấu này. Hình không vẽ người và xe đang chạy, nên cạnh hai dấu này có khi không có gì.
5. **{ui:pathSlider}.** Kéo thanh trượt, hoặc nhấn phím mũi tên trái và phải, để đưa xe đi lại từng đoạn.

Danh sách bên cạnh hình ghi cùng những điều đó bằng chữ.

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
2. Tìm dấu X đỏ trong hình để biết lỗi xảy ra ở đâu.
3. Nhấn {ui:retryLesson} để lái lại từ đầu bài.

## Bảy lý do chưa đạt

Tìm lý do bạn gặp, rồi xem nên làm gì ở lần sau.

- {fail:collision}. Xe chạm người, xe khác, tường, cột hoặc vật cản. Hãy đi chậm và nhìn gương, vì cảm biến không báo hai bên hông.
- {fail:curb-contact}. Bánh xe leo lên lề hoặc thân xe đè lên lề. Lốp mới chạm mép lề thì chỉ bị nhắc: khi thấy {ui:curbTouchWarning}, dừng lại rồi đánh lái ra xa lề.
- {fail:out-of-bounds}. Một góc xe ra ngoài khu vực của bài. Khu vực này không được vẽ khi bạn lái, nên hãy đi gần đường vẽ trong hình của bài ở [chương 8](08-lessons.md). Sau lỗi này, hình nhìn từ trên xuống cho thấy ranh giới bằng nét chấm vàng.
- {fail:tipped}. Xe nghiêng quá 30 độ. Hãy đi chậm và tránh để bánh xe leo lên lề.
- {fail:speed-envelope}. Xe chạy trên 15 km/h quá một giây. Hãy để xe tự lăn. Nếu cần ga, chỉ nhấn từng nhịp ngắn.
- {fail:wheel-stop-mounted}. Bánh xe leo qua cục chặn ở cuối ô. Đừng nhấn ga ở đó, hãy để xe tự lăn tới khi dừng.
- {fail:missed-observation}. Từ bài 5, bạn lùi khi nhìn chưa đủ hoặc đã nhìn quá lâu. Tên các chỗ còn thiếu ghi ngay sau lý do. Hãy nhìn đủ bốn chỗ rồi lùi ngay, theo [chương 8](08-lessons.md).

## Lịch sử lượt lái

Park-Core giữ lại các lượt đạt và chưa đạt, để bạn thấy mình tiến bộ. Lái tự do và những lượt bỏ dở không được ghi.

{shot:history | Lịch sử lượt lái, lượt mới nhất ở trên cùng.}

1. Trên màn hình chính, nhấn {ui:openHistory}.
2. Nhấn vào một lượt để xem chi tiết và đường xe đã đi. Những lượt cũ, lưu từ trước khi có hình này, thì không có hình. Nhấn {ui:backToHistory} để trở ra.
3. Muốn xem các lượt cũ hơn, kéo xuống và nhấn {ui:showMoreHistory}.
4. Muốn xóa hết, nhấn {ui:historyReset}, rồi {ui:confirmHistoryReset}. Lịch sử đã xóa thì không lấy lại được, nhưng các bài bạn đã hoàn thành vẫn còn.
