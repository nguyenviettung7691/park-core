import { vi } from '../messages';

/*
 * The text of the main-menu information popups (#131). It states facts about hosting, storage,
 * protection and licences: when one of those changes, change the text with it.
 */

export type InfoTopic = 'license' | 'disclaimer' | 'security' | 'privacy' | 'about';

export interface InfoLink { readonly text: string; readonly href: string }
export interface InfoItem { readonly text: string; readonly link?: InfoLink }
export interface InfoSection {
  readonly heading: string;
  readonly paragraphs?: readonly string[];
  readonly items?: readonly InfoItem[];
  readonly links?: readonly InfoLink[];
}
export interface InfoPage {
  /** Also the label of the footer button. */
  readonly title: string;
  /** Highlighted at the top of the popup. */
  readonly notice?: string;
  readonly sections: readonly InfoSection[];
}

declare const __APP_VERSION__: string | undefined;
declare const __BUILD_REVISION__: string | undefined;

export const REPO_URL = 'https://github.com/nguyenviettung7691/park-core';

/** Footer order. */
export const INFO_TOPICS: readonly InfoTopic[] = ['license', 'disclaimer', 'security', 'privacy', 'about'];

/** This build, as `vite.config.ts` fills it in. */
export const APP_BUILD = {
  version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',
  revision: typeof __BUILD_REVISION__ === 'string' ? __BUILD_REVISION__ : 'unavailable',
};

/** Only a build made on GitHub knows its commit. */
const isPublished = (revision: string) => /^[0-9a-f]{40}$/.test(revision);
const buildName = (revision: string) => (isPublished(revision) ? revision.slice(0, 7) : 'cục bộ');

/** The version and the build in full; any build not made on GitHub gets no link. */
export function versionSection(version: string, revision: string): InfoSection {
  return {
    heading: 'Phiên bản',
    paragraphs: [`Phiên bản ${version}, bản dựng ${buildName(revision)}`],
    ...(isPublished(revision)
      ? { links: [{ text: 'Xem bản dựng này trên GitHub', href: `${REPO_URL}/commit/${revision}` }] } : {}),
  };
}

/** The same in one short line, for the menu's header (#198). */
export function versionLine(version: string, revision: string): string {
  return `${version} · ${isPublished(revision) ? '' : 'bản dựng '}${buildName(revision)}`;
}

export const INFO_PAGES: Readonly<Record<InfoTopic, InfoPage>> = {
  license: {
    title: 'Giấy phép',
    sections: [
      {
        heading: 'Mã nguồn, giao diện và tài liệu — MIT',
        paragraphs: [
          'Gồm mã ứng dụng, thiết kế giao diện, biểu tượng, hình minh họa trong giao diện, công cụ và tài liệu.',
          'Bạn được dùng, sửa và chia sẻ, kể cả cho mục đích thương mại, nếu giữ lại thông báo bản quyền và giấy phép.',
        ],
        links: [{ text: 'Xem giấy phép MIT', href: `${REPO_URL}/blob/main/LICENSE` }],
      },
      {
        heading: 'Mô hình 3D, bản đồ và hình ảnh của chúng — CC BY-NC 4.0',
        paragraphs: [
          'Gồm mô hình xe, bản đồ, tệp thiết kế 3D và ảnh chụp thể hiện các mô hình đó.',
          'Bạn được chia sẻ và chỉnh sửa cho mục đích phi thương mại, nếu ghi nguồn “Park-Core contributors”, kèm liên kết giấy phép và nêu rõ thay đổi.',
        ],
        links: [
          { text: 'Xem phạm vi áp dụng', href: `${REPO_URL}/blob/main/public/assets/LICENSE` },
          { text: 'Xem giấy phép CC BY-NC 4.0', href: 'https://creativecommons.org/licenses/by-nc/4.0/' },
        ],
      },
      {
        heading: 'Phông chữ — SIL Open Font License 1.1',
        paragraphs: ['Inter, JetBrains Mono và Plus Jakarta Sans, thuộc bản quyền của các nhóm tác giả tương ứng.'],
        links: [{ text: 'Xem giấy phép phông chữ', href: `${REPO_URL}/tree/main/public/fonts` }],
      },
      {
        heading: 'Thư viện bên thứ ba — MIT',
        items: [
          {
            text: 'three.js — © 2010–2026 three.js authors.',
            link: { text: 'Giấy phép', href: 'https://github.com/mrdoob/three.js/blob/dev/LICENSE' },
          },
          {
            text: 'cannon-es — © 2015 cannon.js Authors.',
            link: { text: 'Giấy phép', href: 'https://github.com/pmndrs/cannon-es/blob/master/LICENSE' },
          },
          {
            text: 'Workbox — © 2018 Google LLC.',
            link: { text: 'Giấy phép', href: 'https://github.com/GoogleChrome/workbox/blob/v7/LICENSE' },
          },
        ],
      },
      {
        heading: 'Lưu ý',
        paragraphs: ['Đây là bản tóm tắt. Nội dung đầy đủ trong các tệp giấy phép mới có giá trị áp dụng.'],
      },
    ],
  },
  disclaimer: {
    title: 'Miễn trừ trách nhiệm',
    notice: vi.menuNotice,
    sections: [
      {
        heading: 'Chỉ để luyện tập và mô phỏng',
        paragraphs: ['Park-Core giúp bạn làm quen với các thao tác đỗ xe trong môi trường mô phỏng. Ứng dụng không thay thế việc học lái với giáo viên, luật giao thông hay hướng dẫn của nhà sản xuất xe.'],
      },
      {
        heading: 'Không phải tiêu chuẩn lái xe thực tế',
        paragraphs: ['Kích thước, phản ứng của xe, khoảng cách, cảm biến, camera và kết quả chấm điểm đều là mô phỏng và có thể khác thực tế. Đừng dùng chúng làm chuẩn khi lái xe thật.'],
      },
      {
        heading: 'Giới hạn trách nhiệm',
        paragraphs: ['Ứng dụng được cung cấp “nguyên trạng”, không kèm bảo đảm nào. Trong phạm vi pháp luật cho phép, những người đóng góp cho Park-Core không chịu trách nhiệm về tai nạn, thiệt hại, vi phạm hoặc vấn đề nào phát sinh ngoài đời thực từ việc sử dụng ứng dụng.'],
      },
      {
        heading: 'Khi lái xe thật',
        paragraphs: ['Luôn tự quan sát, tuân thủ luật giao thông và chịu trách nhiệm về quyết định của mình. Không sử dụng ứng dụng khi đang lái xe.'],
      },
    ],
  },
  security: {
    title: 'Bảo mật',
    sections: [
      {
        heading: 'Khi bạn dùng ứng dụng',
        items: [
          { text: 'Kết nối tới trang web được mã hóa bằng HTTPS.' },
          { text: 'Không có tài khoản hay mật khẩu, nên không có thông tin đăng nhập để bị lộ.' },
          { text: 'Mã, phông chữ và mô hình đều được tải từ chính trang này. Ứng dụng không chạy quảng cáo hay mã tải từ trang khác.' },
          { text: 'Dữ liệu đã lưu được kiểm tra trước khi dùng. Dữ liệu không đọc được sẽ không được dùng.' },
        ],
      },
      {
        heading: 'Khi phát triển và phát hành',
        items: [
          { text: 'Mã nguồn công khai để ai cũng có thể xem.' },
          { text: 'GitHub tự động quét mã để tìm lỗi bảo mật, tìm khóa bí mật bị lộ và báo thư viện có lỗ hổng.' },
          { text: 'Mỗi phiên bản phải qua kiểm thử tự động trước khi được đưa lên trang.' },
        ],
      },
      {
        heading: 'Báo lỗi bảo mật',
        paragraphs: ['Không biện pháp nào an toàn tuyệt đối. Nếu phát hiện lỗ hổng, hãy báo riêng qua GitHub thay vì đăng công khai (cần tài khoản GitHub).'],
        links: [{ text: 'Báo lỗi bảo mật', href: `${REPO_URL}/security/advisories/new` }],
      },
    ],
  },
  privacy: {
    title: 'Quyền riêng tư',
    sections: [
      {
        heading: 'Ứng dụng không thu thập dữ liệu của bạn',
        paragraphs: ['Không tài khoản, không cookie, không quảng cáo, không công cụ theo dõi hay phân tích. Ứng dụng không gửi dữ liệu luyện tập của bạn đi đâu.'],
      },
      {
        heading: 'Những gì được lưu trong trình duyệt này',
        items: [
          { text: 'Tiến độ bài học, xe, bản đồ và điều kiện lái đã chọn.' },
          { text: 'Cài đặt góc nhìn, âm thanh, đồ họa và điều khiển, cùng câu trả lời của bạn khi được hỏi giảm đồ họa.' },
          { text: 'Hiệu chuẩn tay cầm hoặc vô lăng, kèm tên thiết bị do trình duyệt cung cấp.' },
          { text: 'Lịch sử lượt lái: thời gian, bài học, xe, kết quả và đường xe đã đi trong bài.' },
          { text: `Thông tin máy bạn đã nhập trong phần “${vi.graphicsBenchmarkTitle}”, để lần sau điền lại giúp bạn.` },
          { text: 'Việc bạn đã xem phần làm quen, và các tệp ứng dụng để dùng khi không có mạng.' },
        ],
      },
      {
        heading: 'Cách xóa dữ liệu',
        paragraphs: [`Để xóa lịch sử lái, mở “${vi.openHistory}” rồi chọn “${vi.historyReset}”. Để xóa tất cả, hãy xóa dữ liệu của trang này trong cài đặt trình duyệt. Dữ liệu đã xóa không thể khôi phục.`],
      },
      {
        heading: 'Dịch vụ lưu trữ trang web',
        paragraphs: ['Trang web đặt trên GitHub Pages. GitHub ghi lại địa chỉ IP của người truy cập vì mục đích bảo mật. Các liên kết ra ngoài theo chính sách riêng của trang đó.'],
        links: [
          {
            text: 'GitHub Pages thu thập gì',
            href: 'https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection',
          },
          {
            text: 'Chính sách quyền riêng tư của GitHub',
            href: 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement',
          },
        ],
      },
    ],
  },
  about: {
    title: 'Về ứng dụng',
    sections: [
      versionSection(APP_BUILD.version, APP_BUILD.revision),
      {
        heading: 'Lưu trữ và phát hành',
        paragraphs: ['Trang web tĩnh trên GitHub Pages, không có máy chủ ứng dụng riêng. GitHub Actions kiểm thử và phát hành tự động mỗi khi nhánh main thay đổi.'],
      },
      {
        heading: 'Công nghệ',
        paragraphs: ['TypeScript, Vite, three.js cho đồ họa 3D (WebGL 2), cannon-es cho vật lý, Gamepad API cho tay cầm và vô lăng.'],
      },
      {
        heading: 'Dùng khi không có mạng',
        paragraphs: ['Sau khi các tệp được lưu xong, ứng dụng chạy được khi không có mạng và có thể cài đặt trên trình duyệt hỗ trợ.'],
      },
      {
        heading: 'Góp ý và báo lỗi',
        links: [{ text: 'Mở trang góp ý trên GitHub', href: `${REPO_URL}/issues` }],
      },
    ],
  },
};
