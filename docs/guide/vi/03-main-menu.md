# Màn hình chính

Mọi thứ bắt đầu từ đây. Từ trên xuống là các nút, bài học, xe của bạn rồi đến lái tự do. Hình phần trên của màn hình, với các bài học, có ở [chương 1](01-welcome.md).

## Chọn bài học

Mục {ui:curriculum} xếp chín bài thành một hàng theo thứ tự. Thanh tiến độ phía trên có chín phần, mỗi phần là một bài: bài đã xong có dấu tích, bài tiếp theo có dấu chấm, bài chưa mở có gạch chéo. Cạnh thanh là số bài bạn đã hoàn thành.

Khi mở màn hình chính, bạn thấy ngay bài tiếp theo. Muốn xem các bài khác, kéo hàng sang ngang bằng chuột hoặc ngón tay, hay nhấn hai nút mũi tên ở bên phải. Nếu dùng bàn phím, nhấn phím Tab hoặc các phím mũi tên trái, phải để đi từ bài này sang bài kia.

1. Nhấn vào thẻ của một bài. Hình vẽ, tên và mục tiêu của bài hiện ở phía trên, cùng xe và thiết bị bạn sẽ dùng. Từng bài được hướng dẫn ở [chương 8](08-lessons.md).
2. Nhấn {ui:startStage} để mở trang chuẩn bị.
3. Đọc mục tiêu, thời điểm và thời tiết của bài, rồi nhấn {ui:startDriving}. Muốn đổi bài khác, nhấn {ui:closePreview}.

| Trên thẻ bài | Ý nghĩa |
|---|---|
| {ui:completedStage} | Bạn đã xong bài này và có thể lái lại bất cứ lúc nào |
| {ui:menuUnlocked} | Bài tiếp theo bạn cần làm |
| {ui:lockedStage} | Bạn đọc trước được mục tiêu, nhưng chưa lái được |

## Các nút ở đầu trang

Phần còn lại của Park-Core nằm trên thanh nút ngay dưới tên ứng dụng.

| Nút | Mở ra |
|---|---|
| {ui:openHistory} | Kết quả các lượt lái bài học trước đây ([chương 9](09-results.md)) |
| {ui:help} | Các phím điều khiển và phần làm quen |
| {ui:settingsTitle} | Góc nhìn, đồ họa, âm thanh và điều khiển ([chương 11](11-settings.md)) |
| {ui:guideVi} | Tài liệu này, trong một thẻ mới |

Góc trên bên phải cho biết bạn đang dùng phiên bản nào, đã lái được khi mất mạng chưa và có bản mới hay không ([chương 12](12-offline-install.md)).

Các nút nhỏ ở cuối trang mở thông tin về giấy phép, miễn trừ trách nhiệm, bảo mật, quyền riêng tư và ứng dụng. Cạnh đó là liên kết tới mã nguồn trên GitHub.

## Chọn xe

Có hai xe để tập. Xe bạn chọn được dùng cho cả bài học lẫn lái tự do.

- {ui:sedan}: dài 4,6 m, cao 1,45 m.
- {ui:cuv}: dài 4,35 m, cao 1,62 m. Tầm mắt cao hơn khoảng 18 cm.

1. Kéo xuống mục {ui:setupLabel} và nhấn tên xe. Chiếc xe quay chậm để bạn ngắm từ mọi phía. Bạn cũng xoay được xe bằng tay: kéo xe sang ngang bằng chuột hoặc ngón tay, hay nhấn vào xe rồi dùng các phím mũi tên. Kéo chuột lên hoặc xuống để nhìn xe từ thấp hay từ cao. Vài giây sau khi bạn buông ra, xe lại tự quay.
2. Lái bằng tay cầm hoặc vô lăng? Chọn {ui:gamepad} ở phần {ui:inputSource}, rồi thiết lập theo [chương 4](04-controls.md). Khi chưa thiết lập xong, {ui:startStage} và {ui:startFreeDrive} còn bị mờ.

## Chuẩn bị cho lái tự do

Mục {ui:freeDrive} ở cuối trang có mọi lựa chọn cho một chuyến đi thoải mái, không tính vào tiến độ bài học ([chương 10](10-free-drive.md)). Các bài học không dùng những lựa chọn này, vì mỗi bài đã có sẵn khung cảnh riêng. Park-Core nhớ mọi lựa chọn cho lần sau.

{shot:menu-setup | Mục Lái tự do, với bản đồ đường hai chiều vào giữa trưa.}

1. Nhấn vào hình nhỏ của một bản đồ. Hình lớn cho bạn xem trước nơi đó.
2. Chọn {ui:timeOfDayLabel} và {ui:weatherLabel}. {map:garage} ở trong nhà, không bị mưa hay sương.
3. Ở phần {ui:worldElementsLabel}, chọn có hay không {ui:worldPedestrians}, {ui:worldCars} và {ui:worldObstacles}.
4. Nhấn {ui:startFreeDrive}.
