# Bàn phím, tay cầm và vô lăng

Bạn lái được bằng bàn phím, tay cầm hoặc vô lăng có bàn đạp. Bảng đầy đủ các phím và nút nằm ở [cuối tài liệu](control-card.md), in ra để cạnh màn hình rất tiện.

## Lái bằng bàn phím

Bàn phím và chuột dùng được ngay, không cần thiết lập. Tay trái lo ga, phanh và lái, tay phải gạt số và di chuột.

1. Nhấn {key:throttle} để đi nhanh hơn. Muốn đi chậm, nhả ra và để xe tự lăn.
2. Giữ {key:brake} để phanh. Phím này không làm xe lùi. Muốn lùi, bạn cài số R.
3. Giữ {key:steer} để đánh lái sang trái hoặc phải. Nhả phím, vô lăng tự trả về giữa.
4. Di chuột để nhìn quanh.

## Gạt cần số

Cần số chạy trong một rãnh. Bạn đẩy nó sang phải để vào rãnh, đi lên hoặc xuống tới hàng cần tới, rồi đẩy sang trái để vào số. Từ trên xuống là P, R, N, D.

1. Dừng hẳn xe.
2. Giữ phanh, ít nhất 20%. Với bàn phím, chỉ cần giữ {key:brake}.
3. Nhấn từng phím mũi tên theo bảng. Trên tay cầm, bạn dùng D-pad theo đúng các hướng đó.
4. Khi chữ P, R hoặc D bạn cần đã sáng, xe đã vào số.

| | Sang P | Sang R | Sang D |
|---|---|---|---|
| Đang ở P | | phải, xuống, trái | phải, xuống, xuống, xuống, trái |
| Đang ở R | phải, lên, trái | | phải, xuống, xuống, trái |
| Đang ở D | phải, lên, lên, lên, trái | phải, lên, lên, trái | |

> Trên thẻ trạng thái xe, chữ có dấu ba chấm (ví dụ N…) nghĩa là cần số còn ở trong rãnh. Hãy đẩy sang trái để vào số.

## Kết nối tay cầm hoặc vô lăng

Park-Core cần biết nút nào làm việc gì, nên bạn thiết lập một lần trước khi lái.

1. Cắm thiết bị vào máy, rồi nhấn một nút bất kỳ trên thiết bị để trình duyệt nhận ra.
2. Trên màn hình chính, kéo xuống {ui:setupLabel} và chọn {ui:gamepad} ở phần {ui:inputSource}. Lựa chọn này cũng có trong {ui:settingsTitle}, ở mục {ui:inputTab}.
3. Chọn thiết bị ở ô {ui:device}. Chưa thấy tên? Nhấn {ui:discoverDevices}.
4. Xem danh sách hồ sơ có sẵn ngay bên dưới. Nếu một hồ sơ có nhãn {ui:profileSuggestedTag}, nhấn vào đó. Không có nhãn này? Cứ thử một hồ sơ cùng loại với thiết bị của bạn. Nếu kiểm tra không khớp, xem mục “Tự hiệu chuẩn”.

## Dùng hồ sơ có sẵn

Hồ sơ đã ghi sẵn các nút. Bạn chỉ cần thử từng bộ phận xem có đúng không.

{shot:calibration-profile | Kiểm tra một tay cầm. Bộ phận cần thử sáng lên trong hình.}

Với tay cầm, “vô lăng” là {pad:steer}, còn bàn đạp ga và phanh là {pad:throttle} và {pad:brake}.

1. Làm theo dòng chữ dưới hình. Trong hình này, bạn gạt cần hết sang trái.
2. Khi màn hình báo đã nhận, nhả ra để bộ phận đó về vị trí nghỉ. Bước tiếp theo tự hiện.
3. Làm tương tự cho hết: tay cầm có 4 bước, vô lăng có 6 vì thêm nút số R và D.
4. Nhấn {ui:saveCalibration}. Muốn đổi các nút khác trước khi lưu, làm tiếp phần {ui:lookStepsProgress}.

## Tự hiệu chuẩn

Dùng cách này khi không có hồ sơ phù hợp. Bạn đưa từng bộ phận tới vị trí được yêu cầu và ghi lại.

{shot:calibration-manual | Hiệu chuẩn một vô lăng. Bước đầu tiên là quay hết sang trái.}

Mỗi vị trí ghi một lần, theo thứ tự màn hình đưa ra:

1. Nhấn {ui:calibrate}. Ở ô {ui:calibrationIllustrationType}, chọn {ui:gamepadIllustration} hoặc {ui:wheelIllustration}.
2. Đưa bộ phận tới vị trí được yêu cầu và giữ nguyên. Trong lúc giữ, nhấn {ui:captureCalibrationStep}.
3. Lặp lại cho hết các vị trí: tay cầm có 7, vô lăng có 9. Với nút số R và D, giữ nút đó trong lúc nhấn chuột.
4. Gán các nút còn lại nếu muốn: xi-nhan, đèn, gương, xác nhận bước, các góc nhìn và các việc khác. Việc nào không cần, nhấn {ui:skipLookStep}. Tay cầm đã có sẵn tổ hợp nút cho nhiều việc: màn hình cho biết, bạn cứ bỏ qua.
5. Nhấn {ui:saveCalibration}.

> Ghi mãi không đúng? Mở {ui:rawValues}, cử động bộ phận đó và xem trục hoặc nút số mấy thay đổi. Sửa các ô dưới hình cho khớp, rồi ghi lại từ đầu.

## Lái bằng tay cầm

{pad:throttle} là ga, {pad:brake} là phanh và {pad:steer} là vô lăng. Tên nút trong mục này theo hồ sơ có sẵn. Nếu bạn tự hiệu chuẩn, hãy dùng nút bạn đã gán. Việc nào chưa gán, hoặc D-pad không gạt được số, bạn dùng bàn phím và chuột. Chỉ âm thanh và toàn màn hình là luôn cần bàn phím.

{shot:gamepad-guide | Vị trí các nút trên tay cầm.}

Vài nút làm được nhiều việc hơn tên ghi trong hình:

1. Giữ {pad:lookLeft} để nhìn gương trái. Giữ lâu hơn, bạn ngoái qua vai trái. Nhả ra để nhìn thẳng lại.
2. Giữ {pad:lookRight} để lần lượt nhìn gương chiếu hậu trong, gương phải rồi ngoái qua vai phải.
3. Giữ {pad:lookBack} để nhìn ra phía sau xe.
4. {pad:headlights} là nút ẩn dưới cần analog trái: nhấn cần xuống. Nhấn nhanh để bật đèn pha, giữ khoảng nửa giây để bật gạt mưa.
5. {pad:recenter} nằm dưới cần analog phải. Giữ nút này rồi nhấn D-pad: trái là dây an toàn, lên là đèn khẩn cấp, phải là động cơ, xuống là xác nhận bước.
6. Nhấn nhanh {pad:mirror} để chọn gương. Giữ nút này rồi nhấn D-pad để đổi góc nhìn: lên là trong xe hoặc bám theo xe, phải là camera 360°, trái là quỹ đạo, xuống là cảm biến. Giữ nút này rồi nhấn {pad:lookBack} để bật camera lùi.

> Khi lái bằng tay cầm hoặc vô lăng, các phím chức năng trên bàn phím vẫn dùng được. Chỉ các phím {key:throttle} {key:brake} {key:steer} là không.

## Lái bằng vô lăng

Bạn đánh lái, đạp ga và đạp phanh như trên xe thật. Tên nút số dưới đây theo hồ sơ có sẵn. Nếu bạn tự hiệu chuẩn, hãy dùng nút bạn đã gán.

1. Dừng hẳn và giữ {wheel:brake}.
2. Nhấn {wheel:gearShift} để lùi hoặc tiến. Cần số tự chạy theo rãnh, bạn giữ phanh tới khi chữ R hoặc D sáng lên.
3. Muốn về P, nhấn các phím mũi tên trên bàn phím theo bảng ở mục “Gạt cần số”. Vô lăng không có nút cho số P.
4. Dùng chuột để nhìn quanh. Phanh tay, xi-nhan, đèn, xác nhận bước, góc nhìn và các việc khác dùng bàn phím, theo [bảng phím](control-card.md). Muốn dùng nút trên vô lăng, gán chúng ở phần {ui:lookStepsProgress} khi thiết lập.

## Khi thiết bị bị ngắt

Nếu tay cầm hoặc vô lăng mất kết nối lúc đang lái, Park-Core tự tạm dừng để xe không chạy tiếp.

1. Cắm lại thiết bị, rồi nhấn một nút bất kỳ trên đó.
2. Trong bảng tạm dừng, chọn lại thiết bị ở ô {ui:device} nếu chưa thấy tên của nó.
3. Nhấn {ui:verifySavedCalibration}. Bạn không phải thiết lập lại từ đầu.
4. Nhả hết ga và phanh, rồi chọn {ui:resumeLesson} hoặc {ui:resumePreview}.

Lần sau mở lại Park-Core, bạn cũng làm như vậy trước khi lái: nhấn một nút trên thiết bị, vào mục {ui:setupLabel}, chọn lại thiết bị rồi nhấn {ui:verifySavedCalibration}.

> Muốn lái tiếp mà không có thiết bị? Đổi {ui:inputSource} về {ui:keyboard} ngay trong bảng tạm dừng.
