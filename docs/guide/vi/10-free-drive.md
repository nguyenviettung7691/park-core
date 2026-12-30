# Lái tự do

Không có bài học, không có kết quả, chỉ có bạn và chiếc xe. Lái tự do không mở khóa bài học và không ghi vào lịch sử.

## Bắt đầu một chuyến

Bạn chọn bản đồ, thời điểm, thời tiết và những gì xuất hiện trên đường ở mục {ui:freeDrive}, như [chương 3](03-main-menu.md) đã chỉ.

1. Chọn xong, nhấn {ui:startFreeDrive}.
2. Thắt dây, cài số và lái như trong bài học.
3. Muốn về chỗ xuất phát, nhấn {key:pause} rồi chọn {ui:resetPreview}.
4. Muốn đổi bản đồ, nhấn {key:pause}, chọn {ui:closePreview} rồi chọn lại.

## Người, xe và vật cản

Ba công tắc ở phần {ui:worldElementsLabel} quyết định trên đường có những gì. Muốn tập yên tĩnh, hãy tắt cả ba.

| Công tắc | Khi bật |
|---|---|
| {ui:worldPedestrians} | Có người đi lại ở mọi bản đồ |
| {ui:worldCars} | Có ô tô chạy ở mọi bản đồ |
| {ui:worldObstacles} | Có thêm xe máy và xe đỗ, hoặc đá và cành cây ở công viên |

Người và xe cố tránh bạn, nhưng không phải lúc nào cũng kịp:

- Người đi bộ dừng chờ hoặc né khi xe bạn chạy tới. Nếu bạn đứng chắn lối, họ đi vòng hoặc quay lại.
- Ô tô phanh khi bạn ở phía trước. Nếu bạn đứng chắn, xe chờ tới khi bạn đi tiếp. Riêng ở {map:roadside}, xe có thể vượt bạn ở đoạn giữa phố. Ở {map:alley}, {map:two-way} và {map:park}, xe gặp bạn đối đầu thì chờ vài giây rồi lùi lại theo đường cũ.
- Trong mưa và sương mù, các ô tô đều chạy chậm lại, trừ ở {map:garage} và những chỗ có mái che của {map:carpark}.

## Sáu bản đồ

Mới bắt đầu, hãy chọn {map:garage}. Muốn tập đỗ sát lề, chọn {map:roadside}, {map:two-way} hoặc {map:park}. Muốn quen chỗ hẹp, chọn {map:alley}. Các hình dưới đây đều nhìn từ trên cao.

{shot:map-garage | Rộng, nằm trong nhà, xe chạy một chiều. Có hai dốc, nhiều cột và ô kẻ vạch. Hợp để tập lùi vào ô.}

{shot:map-roadside | Phố mua sắm dài khoảng 100 m, hai làn cùng chiều, có đường vòng quanh một dãy nhà. Hợp để tập đỗ song song.}

{shot:map-alley | Các ngõ nhỏ giữa hai dãy nhà, chỉ rộng hơn xe một chút. Hợp để tập lái chậm và canh gương.}

{shot:map-two-way | Phố có cửa hàng, vạch sang đường và xe đỗ sát lề. Hợp để tập đỗ khi có xe qua lại.}

{shot:map-park | Con đường qua công viên có hồ sen và nhiều cây, mỗi bên có một chỗ đỗ rải sỏi. Hợp để tập tấp vào ven đường.}

{shot:map-carpark | Ba tầng, xe chạy một chiều, hai tầng dưới có mái che. Hợp để tập lên xuống dốc và rẽ vào ô xiên.}

Ở {map:garage} và {map:carpark}, các góc khuất có gương cầu lồi. [Chương 6](06-views.md) chỉ cách dùng.

## Thời điểm

Thời điểm chỉ thay đổi ánh sáng, không thay đổi cách xe chạy.

- {time:daytime}, {time:noon} và {time:afternoon}: trời sáng, dễ nhìn nhất.
- {time:daybreak} và {time:sunset}: ánh sáng yếu hơn, các xe khác đã bật đèn.
- {time:night}: rất tối. Hãy nhấn {key:headlights} trước khi đi.

Đèn đường, biển hiệu và cửa hàng sáng lên vào {time:daybreak}, {time:sunset} và {time:night}, và khi có {weather:fog}, {weather:heavy-rain} hoặc {weather:storm}. Đèn ở chỗ có mái che, như trong {map:garage}, luôn bật. Dưới mỗi đèn có một vệt sáng nhạt trên mặt đất. Vệt sáng giúp bạn thấy ai đang đứng ở đó, nhưng bạn vẫn cần bật đèn pha.

{shot:night | Ban đêm trên đường 1 chiều. Dưới mỗi đèn đường có ánh sáng nhạt, nhưng bạn chỉ thấy rõ phần đường trong vệt đèn pha.}

## Thời tiết

Mưa làm mặt đường trơn hơn, nên xe phanh dài hơn. Mưa và sương mù cũng che mất phía xa. Ở {map:garage} và những chỗ có mái che của {map:carpark}, mặt đường luôn khô. Sân thượng và các dốc lên xuống sân thượng thì bị ướt.

| Thời tiết | Độ bám của lốp | Phía xa bị che hẳn từ |
|---|---|---|
| {weather:clear}, {weather:cloudy} | Bình thường | Không bị che |
| {weather:fog} | Bình thường | 25 m |
| {weather:light-rain} | Còn 75% | 120 m |
| {weather:heavy-rain} | Còn 60% | 60 m |
| {weather:storm} | Còn 55% | 40 m |

{shot:fog | Sương mù trong ngõ. Cuối ngõ đã mờ hẳn.}

{shot:storm | Giông bão trong ngõ. Hãy bật cả đèn pha và gạt mưa.}

> Trời mưa, hãy phanh sớm hơn và đừng đánh lái gấp.

## Khi va chạm

Chuyến lái dừng ngay khi thân xe chạm người, xe khác hoặc vật cản. Chuyến lái cũng dừng khi bạn ra khỏi bản đồ, qua cổng hoặc qua cuối đường, với thông báo {ui:contactStopMapEnd} Lúc này bạn không lái tiếp từ chỗ cũ được.

{shot:contact | Xe vừa chạm đuôi một xe đang đỗ.}

1. Đọc thông báo để biết vì sao xe dừng: chạm người, chạm xe đang chạy, chạm vật cản như xe đỗ, hay đã hết khu vực lái.
2. Nhấn {ui:putBack}. Xe về một chỗ an toàn bạn vừa đi qua, đứng yên ở số P và đã kéo phanh tay. Thời điểm, thời tiết, người và xe trên đường vẫn như trước.
3. Muốn về chỗ xuất phát và lái lại từ đầu, nhấn {ui:resetPreview}.
4. Muốn đổi bản đồ hoặc nghỉ, nhấn {ui:closePreview}.

Bạn không cần dùng chuột. {ui:putBack} đã được chọn sẵn, nên chỉ cần nhấn Enter trên bàn phím, hoặc nút tạm dừng trên tay cầm hay vô lăng.

> Nếu lại va chạm ngay sau đó, xe về chỗ xa hơn. Khi không còn chỗ nào an toàn ở gần, xe về chỗ xuất phát.
