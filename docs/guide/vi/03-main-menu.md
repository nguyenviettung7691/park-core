# Màn hình chính

Mọi thứ bắt đầu từ đây: chọn bài, chọn xe, chuẩn bị cho lái tự do và mở phần cài đặt. Hình phần trên của màn hình, với các bài học, có ở [chương 1](01-welcome.md).

## Chọn bài học

Mục {ui:curriculum} xếp chín bài theo thứ tự, kèm số bài bạn đã hoàn thành.

1. Nhấn vào thẻ của một bài. Hình vẽ, tên và mục tiêu của bài hiện ở phía trên. Từng bài được hướng dẫn ở [chương 8](08-lessons.md).
2. Nhấn {ui:startStage} để mở trang chuẩn bị.
3. Đọc mục tiêu, thời điểm và thời tiết của bài, rồi nhấn {ui:startDriving}. Muốn đổi bài khác, nhấn {ui:closePreview}.

| Trên thẻ bài | Ý nghĩa |
|---|---|
| {ui:completedStage} | Bạn đã xong bài này và có thể lái lại bất cứ lúc nào |
| {ui:menuUnlocked} | Bài tiếp theo bạn cần làm |
| {ui:lockedStage} | Bạn đọc trước được mục tiêu, nhưng chưa lái được |

## Các nút ở cuối trang

Phần còn lại của Park-Core nằm ở bốn nút và hai liên kết cuối trang. Các nút nhỏ dưới cùng mở thông tin về giấy phép, miễn trừ trách nhiệm, bảo mật, quyền riêng tư và ứng dụng. Cạnh đó là liên kết tới mã nguồn trên GitHub.

| Nút | Mở ra |
|---|---|
| {ui:freeDrive} | Bản đồ bạn đã chọn, lái thoải mái và không tính vào tiến độ bài học ([chương 10](10-free-drive.md)) |
| {ui:openHistory} | Kết quả các lượt lái bài học trước đây ([chương 9](09-results.md)) |
| {ui:help} | Các phím điều khiển và phần làm quen |
| {ui:settingsTitle} | Góc nhìn, đồ họa, âm thanh và điều khiển ([chương 11](11-settings.md)) |
| {ui:guideVi} | Tài liệu này, trong một thẻ mới |
| {ui:guideEn} | Bản tiếng Anh của tài liệu này, trong một thẻ mới |

## Chọn xe

Có hai xe để tập. Xe bạn chọn được dùng cho cả bài học lẫn lái tự do.

- {ui:sedan}: dài 4,6 m, cao 1,45 m.
- {ui:cuv}: dài 4,35 m, cao 1,62 m. Tầm mắt cao hơn khoảng 18 cm.

1. Kéo xuống mục {ui:setupLabel} và chọn xe ở ô {ui:vehicleLabel}.
2. Lái bằng tay cầm hoặc vô lăng? Đổi luôn ô {ui:inputSource}, rồi thiết lập theo [chương 4](04-controls.md). Khi chưa thiết lập xong, {ui:startStage} và {ui:freeDrive} còn bị mờ.

## Chuẩn bị cho lái tự do

Các ô còn lại trong mục {ui:setupLabel} chỉ dành cho lái tự do, vì mỗi bài học đã có sẵn khung cảnh riêng. Park-Core nhớ mọi lựa chọn cho lần sau.

{shot:menu-setup | Mục Xe và điều khiển, với bản đồ đường hai chiều vào giữa trưa.}

Bạn đi lần lượt từ trên xuống:

1. Chọn nơi lái ở {ui:freeDriveMapLabel}.
2. Chọn {ui:timeOfDayLabel} và {ui:weatherLabel}. {map:garage} ở trong nhà, không bị mưa hay sương.
3. Ở phần {ui:worldElementsLabel}, chọn có hay không {ui:worldPedestrians}, {ui:worldCars} và {ui:worldObstacles}.
4. Kéo xuống, nhấn {ui:freeDrive}.
