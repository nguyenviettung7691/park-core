# Chào mừng bạn đến với Park-Core

Park-Core là phần mềm mô phỏng đỗ xe 3D, chạy ngay trong trình duyệt. Bạn ngồi vào ghế lái, tập từng bài một và thử lại bao nhiêu lần cũng được.

## Bắt đầu từ màn hình chính

Park-Core có chín bài học, từ dễ đến khó. Xong bài này thì bài tiếp theo mở ra. Khi muốn lái thoải mái, bạn kéo xuống mục {ui:freeDrive}, chọn bản đồ, thời điểm và thời tiết, rồi nhấn {ui:startFreeDrive}.

{shot:menu | Màn hình chính. Bài đang chọn có viền sáng, bài đã xong có dấu tích xanh, bài chưa mở có hình ổ khóa.}

1. Chọn một bài trong {ui:curriculum}. Mục tiêu của bài hiện ở phía trên.
2. Muốn đổi xe, kéo xuống mục {ui:setupLabel}.
3. Nhấn {ui:startStage}, đọc phần chuẩn bị, rồi nhấn {ui:startDriving}.

> Lần đầu mở Park-Core, bạn sẽ thấy vài trang làm quen ngắn. Muốn xem lại, mở {ui:help} rồi chọn {ui:replayTutorial}.

## Bạn cần chuẩn bị gì

Một chiếc laptop hoặc máy tính để bàn là đủ, không phải cài đặt gì trước.

1. **Máy tính.** Máy yếu nhất đã đo là laptop Intel Core i5-13420H, đồ họa tích hợp, RAM 16 GB: khoảng 60 hình mỗi giây trên cả sáu bản đồ, ở mức đồ họa cao nhất. Máy yếu hơn có thể vẫn chạy được. Nếu hình bị giật, hãy giảm mức đồ họa theo [chương 11](11-settings.md).
2. **Màn hình.** Cần rộng ít nhất 1024 điểm ảnh, nên điện thoại chưa phù hợp. Nếu cửa sổ hẹp hơn, một dải thông báo hiện ở đầu trang: hãy mở rộng cửa sổ hoặc thu nhỏ trang.
3. **Trình duyệt.** Cần có WebGL2, công nghệ vẽ hình 3D trên trang web. Hãy dùng Chrome hoặc Edge bản mới. Không chắc máy có WebGL2? Cứ mở thử một bài: nếu máy không hỗ trợ, màn hình sẽ báo cho bạn biết.
4. **Bàn phím và chuột.** Bạn lái được ngay, không phải thiết lập gì.
5. **Tay cầm hoặc vô lăng, nếu có.** Chọn ở {ui:inputSource} rồi thiết lập trước khi lái.
6. **Mạng.** Chỉ cần cho lần mở đầu tiên. Khi màn hình chính hiện dòng {ui:offlineReady}, bạn có thể ngắt mạng mà vẫn lái được.

## Cách đọc tài liệu này

Tên nút và tên mục được in màu tím, đúng như trên màn hình, ví dụ {ui:startStage}. Phím bấm được vẽ thành ô, ví dụ {key:pause}. Trên màn hình, mỗi bài học được gọi là {ui:historyStage}: bài 5 trong tài liệu này là giai đoạn 5.

## Giới hạn của bản thử nghiệm

Park-Core còn là bản thử nghiệm và chưa được xác nhận để dùng trong đào tạo lái xe. Phần mềm không thay thế giáo viên dạy lái. Khi tập, bạn hãy nhớ:

- Xe trong Park-Core dùng thông số phổ thông, nên sẽ không giống hẳn xe của bạn.
- Cảm biến chỉ hỗ trợ quan sát và có thể bỏ sót vật cản.
- Đường {ui:aidTrajectory} vẽ trên mặt đất chỉ là ước tính.
- Tay cầm và một số vô lăng có thể rung, nhưng không có phản hồi lực.

> Hoàn thành một bài ở đây không có nghĩa là bạn đã sẵn sàng đỗ xe ngoài đường. Hãy tập trên xe thật cùng giáo viên.
