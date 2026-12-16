import { podcastStories } from './podcast';
import { BuddyAppData } from '../types/domain';
import { DEFAULT_POINTS_POLICY, getCurrentMonthKey, getTodayDateKey } from '../services/pointsPolicy';

/**
 * Distinct version constants for Buddy v2.2 Content Management & Safe Data Migration:
 * - BUDDY_APP_VERSION: UI & feature release version
 * - SEED_CONTENT_VERSION: System content library version (tasks, steps, stories, growth journey, schedule)
 * - BUDDY_DATA_SCHEMA_VERSION: Persistent storage schema version
 */
declare const __BUDDY_BUILD_TIME__: string | undefined;
declare const __BUDDY_GIT_COMMIT__: string | undefined;

function resolveBuildTime(): string {
  if (typeof __BUDDY_BUILD_TIME__ !== 'undefined' && __BUDDY_BUILD_TIME__) {
    return __BUDDY_BUILD_TIME__;
  }
  if (typeof process !== 'undefined' && process.env?.VITE_BUILD_TIME) {
    return process.env.VITE_BUILD_TIME;
  }
  return new Date().toISOString();
}

function resolveGitCommitShort(): string {
  if (typeof __BUDDY_GIT_COMMIT__ !== 'undefined' && __BUDDY_GIT_COMMIT__) {
    return __BUDDY_GIT_COMMIT__;
  }
  if (typeof process !== 'undefined') {
    if (process.env?.VITE_GIT_COMMIT) return process.env.VITE_GIT_COMMIT.slice(0, 12);
    if (process.env?.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  }
  return 'local-preview';
}

export const BUDDY_APP_VERSION = '2.6.0';
export const SEED_CONTENT_VERSION = 2026121603;
export const BUDDY_DATA_SCHEMA_VERSION = 2;
export const BUDDY_BUILD_TIME = resolveBuildTime();
export const BUDDY_GIT_COMMIT_SHORT = resolveGitCommitShort();

export function createInitialSeedData(): BuddyAppData {
  const todayKey = getTodayDateKey();
  const monthKey = getCurrentMonthKey();

  return {
    appVersion: BUDDY_APP_VERSION,
    contentVersion: SEED_CONTENT_VERSION,
    schemaVersion: BUDDY_DATA_SCHEMA_VERSION,
    seedContentVersion: SEED_CONTENT_VERSION,
    deletedBuiltinTaskIds: [],
    deletedBuiltinStoryIds: [],
    deletedBuiltinTopicIds: [],
    profile: {
      id: 'child-minh-anh',
      displayName: 'Minh Anh',
      nickname: 'Minh Anh',
      ageGroup: '6-8',
      ageYears: 8,
      avatarColor: '#EAF3FF',
      currentCycleMonth: monthKey,
      isDemoProfile: true,
      parentConsentGranted: false,
      characterVariant: 'girl',
    },
    voicePreference: {
      gender: 'female',
      femaleVoiceId: 'Leda',
      volume: 0.9,
      muted: false,
      speechRate: 0.95,
      preferServerTts: true,
      updatedAt: new Date().toISOString(),
    },
    pointsPolicy: { ...DEFAULT_POINTS_POLICY },
    tasks: [
      {
        id: 'task-backpack',
        slug: 'chuan-bi-cap-sach',
        title: 'Chuẩn bị cặp sách',
        subtitle: 'Sắp xếp sách giáo khoa, vở học và hộp bút gọn gàng cho ngày mai',
        category: 'preparation',
        iconName: 'Backpack',
        themeColor: 'ice',
        coverIllustration: 'pack-books',
        estimatedMinutes: 5,
        starReward: 2,
        approvalStatus: 'approved',
        lastApprovedAt: '2026-11-01T08:00:00.000Z',
        sourceType: 'builtin',
        contentVersion: SEED_CONTENT_VERSION,
        customizedByParent: false,
        steps: [
          {
            id: 'step-bp-1',
            stepNumber: 1,
            actionTitle: 'Xem thời khóa biểu ngày mai',
            instruction: 'Mở thời khóa biểu trên bàn học để xem ngày mai có những môn gì.',
            buddySpeech:
              'Bạn ơi! Ngày mai chúng mình sẽ học những môn gì nhỉ? Bạn mở thời khóa biểu trên bàn học ra, mình cùng xem nhé!',
            simpleExplanation:
              'Bước nhỏ nè: 1. Tìm cột tên ngày mai trên thời khóa biểu. 2. Đọc từ trên xuống dưới tên các môn học. Xong rồi mình qua bước lấy sách nha!',
            buddyPraise: 'Tuyệt lắm! Xem thời khóa biểu trước giúp chúng mình không bao giờ quên sách vở.',
            illustrationKey: 'schedule-check',
          },
          {
            id: 'step-bp-2',
            stepNumber: 2,
            actionTitle: 'Chuẩn bị sách giáo khoa',
            instruction: 'Lựa chọn sách giáo khoa đúng theo các môn học của ngày mai đặt lên bàn.',
            buddySpeech:
              'Mình biết các môn học của ngày mai rồi! Bạn tìm từng quyển sách giáo khoa theo đúng thời khóa biểu và xếp gọn lên mặt bàn nhé!',
            simpleExplanation:
              'Bạn nhìn tên môn đầu tiên, tìm quyển sách giáo khoa có tên môn đó đặt lên bàn. Cứ làm lần lượt từng môn cho tới hết cột ngày mai nhé!',
            buddyPraise: 'Tuyệt vời! Bạn đã chọn đủ sách giáo khoa cho các môn ngày mai rồi!',
            illustrationKey: 'take-books',
          },
          {
            id: 'step-bp-3',
            stepNumber: 3,
            actionTitle: 'Chuẩn bị vở học',
            instruction: 'Sắp xếp các quyển vở ghi và vở bài tập cần thiết tương ứng với từng môn.',
            buddySpeech:
              'Giờ mình chuẩn bị vở học nhé! Bạn lấy các quyển vở ghi và vở bài tập tương ứng với từng môn ngày mai rồi đặt ngay cạnh chồng sách nào!',
            simpleExplanation:
              'Mỗi môn học thường có một quyển vở ghi hoặc vở bài tập đi kèm. Bạn mở trang bìa xem nhãn vở cho đúng môn rồi xếp gọn thành chồng nhé!',
            buddyPraise: 'Khéo tay quá! Sách giáo khoa và vở học đã sẵn sàng đủ cả rồi kìa.',
            illustrationKey: 'pack-books',
          },
          {
            id: 'step-bp-4',
            stepNumber: 4,
            actionTitle: 'Kiểm tra hộp bút và đồ dùng học tập',
            instruction: 'Mở hộp bút kiểm tra bút, thước kẻ, tẩy và các đồ dùng cần cho môn ngày mai.',
            buddySpeech:
              'Các bạn bút chì, thước kẻ và cục tẩy đã có mặt đầy đủ chưa nhỉ? Bạn mở hộp bút kiểm tra kỹ rồi đóng nắp gọn gàng nhé!',
            simpleExplanation:
              'Mình đếm nhanh 3 món cơ bản: 1. Bút viết hoặc bút chì còn mực/ngòi. 2. Cục tẩy sạch. 3. Thước kẻ. Nếu mai có Mỹ thuật thì nhớ thêm hộp màu nha!',
            buddyPraise: 'Chuẩn bị hộp bút kỹ càng như vậy, ngày mai vào lớp viết bài sẽ thật yên tâm!',
            illustrationKey: 'pencil-case',
          },
          {
            id: 'step-bp-5',
            stepNumber: 5,
            actionTitle: 'Xếp đồ vào cặp và kiểm tra lần cuối',
            instruction: 'Xếp sách to sát lưng cặp, vở nhỏ phía trước, cất hộp bút, kéo khóa và đặt cặp gọn gàng.',
            buddySpeech:
              'Chỉ còn bước cuối cùng thôi nè! Bạn xếp sách to phía sau, vở nhỏ phía trước, cất hộp bút vào ngăn nhỏ, kéo khóa cặp rồi kiểm tra lại một vòng nhé!',
            simpleExplanation:
              'Làm lần lượt: 1. Cho sách to vào ngăn chính sát lưng cặp. 2. Đặt vở nhỏ phía trước để không quăn góc. 3. Cất hộp bút và kéo hết khóa cặp rồi đặt cạnh bàn học.',
            buddyPraise: 'Chúng mình làm được rồi! Cặp sách của bạn đã gọn gàng và sẵn sàng cho ngày mai!',
            illustrationKey: 'water-bottle',
          },
        ],
      },
      {
        id: 'task-study-desk',
        slug: 'don-goc-hoc-tap',
        title: 'Dọn góc học tập',
        subtitle: 'Giữ mặt bàn sạch thoáng để học bài thật tập trung',
        category: 'tidy',
        iconName: 'BookOpenCheck',
        themeColor: 'mint',
        coverIllustration: 'tidy-desk',
        estimatedMinutes: 5,
        starReward: 2,
        approvalStatus: 'approved',
        lastApprovedAt: '2026-11-01T08:00:00.000Z',
        sourceType: 'builtin',
        contentVersion: SEED_CONTENT_VERSION,
        customizedByParent: false,
        steps: [
          {
            id: 'step-sd-1',
            stepNumber: 1,
            actionTitle: 'Thu gom và phân loại sách vở',
            instruction: 'Gom sách giáo khoa, vở viết và giấy tờ trên mặt bàn thành từng nhóm gọn gàng.',
            buddySpeech:
              'Bàn học vừa đồng hành cùng bạn học bài xong rồi! Bạn gom sách giáo khoa riêng một chồng, vở viết riêng một chồng và tách riêng giấy nháp cũ nhé!',
            simpleExplanation:
              'Mình làm thành 2 việc nhỏ: 1. Gom các quyển sách vở đang mở, gấp gọn lại và xếp chồng ngay ngắn. 2. Tách riêng giấy nháp không dùng nữa sang một bên.',
            buddyPraise: 'Mặt bàn đã gọn gàng hơn hẳn rồi đó bạn!',
            illustrationKey: 'sort-books',
          },
          {
            id: 'step-sd-2',
            stepNumber: 2,
            actionTitle: 'Cất sách và đồ dùng đúng vị trí',
            instruction: 'Xếp sách vở thẳng hàng lên giá sách và cất bút, thước, tẩy vào hộp hoặc ống bút.',
            buddySpeech:
              'Bây giờ mình đưa từng món về đúng ngôi nhà của nó nhé! Bạn xếp sách vở lên giá sách và cắm gọn bút, thước vào ống đựng hoặc hộp bút nào!',
            simpleExplanation:
              'Đặt quyển sách cao vào góc trong của kệ, quyển nhỏ ở ngoài để dễ thấy. Sau đó nhặt hết bút chì, bút màu, cục tẩy cất vào hộp bút nhé!',
            buddyPraise: 'Giá sách thẳng tắp và hộp bút ngăn nắp quá, mình khen bạn rất khéo tay!',
            illustrationKey: 'pen-holder',
          },
          {
            id: 'step-sd-3',
            stepNumber: 3,
            actionTitle: 'Lau sạch mặt bàn và kiểm tra lại',
            instruction: 'Bỏ giấy vụn vào sọt rác, dùng khăn mềm lau sạch mặt bàn và kiểm tra lại góc học tập.',
            buddySpeech:
              'Bước cuối giúp góc học tập sáng bóng nè! Bạn bỏ giấy vụn vào sọt rác, lấy khăn mềm lau nhẹ khắp mặt bàn rồi nhìn kiểm tra lại một lượt nhé!',
            simpleExplanation:
              '1. Nhặt vụn tẩy và giấy nháp bỏ vào sọt rác. 2. Dùng khăn mềm lau nhẹ từ trái sang phải khắp mặt bàn. 3. Đẩy ghế vào gọn gàng.',
            buddyPraise: 'Góc học tập của bạn sạch bong và thoáng đãng, nhìn thật thích mắt!',
            illustrationKey: 'wipe-table',
          },
        ],
      },
      {
        id: 'task-toys',
        slug: 'don-do-choi',
        title: 'Cất đồ chơi gọn gàng',
        subtitle: 'Thu gom, phân loại và cất đồ chơi đúng nơi quy định sau giờ chơi',
        category: 'tidy',
        iconName: 'Blocks',
        themeColor: 'yellow',
        coverIllustration: 'toy-box',
        estimatedMinutes: 6,
        starReward: 2,
        approvalStatus: 'approved',
        lastApprovedAt: '2026-11-01T08:00:00.000Z',
        sourceType: 'builtin',
        contentVersion: SEED_CONTENT_VERSION,
        customizedByParent: false,
        steps: [
          {
            id: 'step-ty-1',
            stepNumber: 1,
            actionTitle: 'Thu gom đồ chơi sau khi chơi',
            instruction: 'Nhặt toàn bộ đồ chơi đang nằm trên sàn và góc phòng gom về một chỗ.',
            buddySpeech:
              'Giờ chơi vui quá! Bây giờ mình cùng nhặt hết các bạn đồ chơi đang nằm trên sàn gom về một chỗ để không ai dẫm phải nhé!',
            simpleExplanation:
              'Bạn nhìn một vòng quanh thảm chơi và gầm ghế, nhặt từng món đồ chơi đặt gọn lại một góc trước khi mình phân loại nhé!',
            buddyPraise: 'Sàn nhà thoáng hẳn ra rồi, bạn thu gom nhanh tay quá!',
            illustrationKey: 'building-blocks',
          },
          {
            id: 'step-ty-2',
            stepNumber: 2,
            actionTitle: 'Phân loại đồ chơi',
            instruction: 'Phân loại các khối lắp ráp, xe đồ chơi và thú bông thành từng nhóm riêng.',
            buddySpeech:
              'Bây giờ mình phân loại cho các bạn đồ chơi về đúng đội nhé! Các khối lắp ráp vào một hộp, xe đồ chơi vào một nhóm và thú bông ngồi riêng với nhau nha!',
            simpleExplanation:
              'Làm từng nhóm một: trước tiên nhặt hết khối lắp ráp bỏ vào hộp, tiếp theo gom các bạn xe đồ chơi, cuối cùng gom các bạn thú bông nhé!',
            buddyPraise: 'Bạn phân loại rõ ràng quá, lần sau muốn tìm món nào là thấy ngay!',
            illustrationKey: 'plush-friends',
          },
          {
            id: 'step-ty-3',
            stepNumber: 3,
            actionTitle: 'Cất đồ chơi đúng nơi quy định',
            instruction: 'Đặt hộp đồ chơi, xe và các bạn thú bông ngay ngắn lên kệ hoặc góc quy định.',
            buddySpeech:
              'Bước cuối cùng rồi nè! Bạn đậy nắp hộp đồ chơi, đặt hộp và các bạn thú bông lên kệ đúng nơi quy định để phòng thật rộng rãi nhé!',
            simpleExplanation:
              'Đặt hộp đồ chơi nặng ở ngăn kệ thấp cho an toàn, rồi xếp các bạn thú bông ngồi tựa lưng ngay ngắn trên kệ hoặc góc giường nhé!',
            buddyPraise: 'Căn phòng gọn gàng tinh tươm rồi, bạn giữ gìn đồ chơi khéo lắm!',
            illustrationKey: 'toy-box',
          },
        ],
      },
      {
        id: 'task-wash-hands',
        slug: 'rua-tay-sach-khoe',
        title: 'Rửa tay sạch sẽ',
        subtitle: 'Rửa tay đúng cách với xà phòng để bảo vệ sức khỏe mỗi ngày',
        category: 'hygiene',
        iconName: 'Sparkles',
        themeColor: 'peach',
        coverIllustration: 'wash-hands',
        estimatedMinutes: 3,
        starReward: 2,
        approvalStatus: 'approved',
        lastApprovedAt: '2026-11-01T08:00:00.000Z',
        sourceType: 'builtin',
        contentVersion: SEED_CONTENT_VERSION,
        customizedByParent: false,
        steps: [
          {
            id: 'step-wh-1',
            stepNumber: 1,
            actionTitle: 'Làm ướt tay và lấy xà phòng',
            instruction: 'Đứng gọn bên bồn rửa tay, mở vòi làm ướt hai bàn tay và lấy lượng xà phòng vừa đủ.',
            buddySpeech:
              'Mình cùng tạo những đám mây bọt xà phòng thơm mát nhé! Bạn mở vòi nước vừa phải làm ướt hai bàn tay, rồi nhấn lấy một lượng xà phòng vừa đủ nào!',
            simpleExplanation:
              '1. Xắn tay áo lên một chút cho khỏi ướt. 2. Mở vòi nước nhẹ, xoa ướt hai bàn tay. 3. Nhấn một lần vòi xà phòng vào lòng bàn tay nhé!',
            buddyPraise: 'Bọt xà phòng thơm mát đã sẵn sàng trên tay bạn rồi!',
            illustrationKey: 'soap-bubbles',
          },
          {
            id: 'step-wh-2',
            stepNumber: 2,
            actionTitle: 'Xoa xà phòng và chà rửa các vùng của bàn tay',
            instruction: 'Chà kỹ lòng bàn tay, mu bàn tay, kẽ ngón tay và đầu ngón tay (có thể bật bộ đếm hỗ trợ 20 giây).',
            buddySpeech:
              'Bây giờ bạn chà đều hai lòng bàn tay, mu bàn tay, đan các kẽ ngón tay và xoay từng đầu ngón tay nhé! Bạn có thể bấm bộ đếm 20 giây để đếm nhịp cùng mình nha!',
            simpleExplanation:
              'Chà theo 4 vùng nhỏ: 1. Chà hai lòng bàn tay. 2. Chà mu bàn tay trái và phải. 3. Đan các ngón tay chà sạch kẽ ngón. 4. Xoay tròn hai ngón cái và đầu ngón tay.',
            buddyPraise: 'Bạn chà tay kỹ lắm, đôi bàn tay sạch bong rồi đó!',
            illustrationKey: 'wash-hands',
          },
          {
            id: 'step-wh-3',
            stepNumber: 3,
            actionTitle: 'Xả sạch, khóa vòi nước và lau khô tay',
            instruction: 'Xả trôi hết bọt dưới vòi nước sạch, khóa vòi cẩn thận rồi lau khô tay bằng khăn sạch.',
            buddySpeech:
              'Đến lúc xả trôi hết bọt dưới làn nước mát rồi! Xả sạch xong bạn nhớ khóa chặt vòi nước để tiết kiệm nước và lau khô hai bàn tay bằng khăn sạch nhé!',
            simpleExplanation:
              '1. Đưa tay dưới vòi nước xoa nhẹ đến khi hết trơn xà phòng. 2. Khóa chặt vòi nước. 3. Thấm khô lòng bàn tay và mu bàn tay vào khăn sạch.',
            buddyPraise: 'Đôi bàn tay của bạn vừa thơm vừa sạch tinh tươm!',
            illustrationKey: 'clean-towel',
          },
        ],
      },
      {
        id: 'task-tomorrow-prep',
        slug: 'chuan-bi-do-dung-ngay-mai',
        title: 'Chuẩn bị đồ dùng ngày mai',
        subtitle: 'Soạn sẵn quần áo và vật dụng cá nhân để buổi sáng thật thảnh thơi',
        category: 'preparation',
        iconName: 'SunMedium',
        themeColor: 'lavender',
        coverIllustration: 'clothes-ready',
        estimatedMinutes: 4,
        starReward: 2,
        approvalStatus: 'approved',
        lastApprovedAt: '2026-11-01T08:00:00.000Z',
        sourceType: 'builtin',
        contentVersion: SEED_CONTENT_VERSION,
        customizedByParent: false,
        steps: [
          {
            id: 'step-tp-1',
            stepNumber: 1,
            actionTitle: 'Chọn quần áo phù hợp cho ngày mai',
            instruction: 'Chọn sẵn bộ đồng phục hoặc quần áo phù hợp thời tiết và hoạt động ngày mai.',
            buddySpeech:
              'Tối nay mình chuẩn bị trước để sáng mai thức dậy thật thảnh thơi nhé! Bạn xem ngày mai có giờ Thể dục hay mặc đồng phục chính khóa, rồi lấy sẵn bộ quần áo ra nào!',
            simpleExplanation:
              '1. Kiểm tra xem mai có tiết Thể dục hay trời se lạnh không. 2. Lấy đủ áo và quần (hoặc váy) đặt phẳng phiu ra ngoài tủ.',
            buddyPraise: 'Bộ quần áo ngày mai đã được chọn thật gọn gàng và phù hợp!',
            illustrationKey: 'clothes-ready',
          },
          {
            id: 'step-tp-2',
            stepNumber: 2,
            actionTitle: 'Chuẩn bị các vật dụng cá nhân',
            instruction: 'Kiểm tra bình nước, mũ, tất sạch và các vật dụng cá nhân cần mang theo.',
            buddySpeech:
              'Tiếp theo mình kiểm tra các vật dụng cá nhân nhé! Bạn xem bình nước sạch, mũ đội đầu, đôi tất và khăn giấy đã có sẵn đủ chưa nào?',
            simpleExplanation:
              'Mình kiểm tra từng món nhỏ: 1. Bình nước cá nhân. 2. Mũ đi nắng hoặc áo khoác nhẹ. 3. Một đôi tất sạch đặt cạnh giày đi học nhé!',
            buddyPraise: 'Chu đáo quá! Mọi vật dụng cá nhân của bạn đều đã đầy đủ rồi.',
            illustrationKey: 'shoes-hat',
          },
          {
            id: 'step-tp-3',
            stepNumber: 3,
            actionTitle: 'Đặt mọi thứ vào vị trí dễ lấy',
            instruction: 'Sắp xếp quần áo, cặp sách và vật dụng cá nhân ở nơi dễ nhìn, dễ lấy cho buổi sáng.',
            buddySpeech:
              'Bước cuối cùng nè! Bạn treo hoặc gấp bộ quần áo ở góc dễ lấy, đặt mũ và vật dụng cá nhân ngay cạnh cặp sách để sáng mai thức dậy là thấy ngay nhé!',
            simpleExplanation:
              'Gom gọn 3 nhóm ở đúng chỗ quen thuộc: quần áo để ở ghế hoặc móc thấp, giày tất ở kệ cửa, cặp sách và bình nước đặt ngay cạnh nhau.',
            buddyPraise: 'Chúng mình làm xong rồi! Sáng mai bạn sẽ có một khởi đầu thật nhẹ nhàng và vui vẻ!',
            illustrationKey: 'check-list',
          },
        ],
      },
    ],
    routines: [
      {
        id: 'routine-morning-wash',
        title: 'Rửa tay & vệ sinh cá nhân buổi sáng',
        period: 'morning',
        dueTime: '06:45',
        linkedTaskId: 'task-wash-hands',
        reminderEnabled: true,
        approvedByParent: true,
        completedDates: [`${monthKey}-01`, `${monthKey}-02`, `${monthKey}-03`, todayKey],
      },
      {
        id: 'routine-afterschool-toys',
        title: 'Dọn đồ chơi gọn gàng sau giờ chơi',
        period: 'after_school',
        dueTime: '17:15',
        linkedTaskId: 'task-toys',
        reminderEnabled: true,
        approvedByParent: true,
        completedDates: [`${monthKey}-01`, `${monthKey}-03`],
      },
      {
        id: 'routine-afterschool-desk',
        title: 'Dọn góc học tập sạch thoáng',
        period: 'after_school',
        dueTime: '18:00',
        linkedTaskId: 'task-study-desk',
        reminderEnabled: true,
        approvedByParent: true,
        completedDates: [`${monthKey}-02`],
      },
      {
        id: 'routine-evening-backpack',
        title: 'Chuẩn bị cặp sách cho ngày mai',
        period: 'evening',
        dueTime: '19:45',
        linkedTaskId: 'task-backpack',
        reminderEnabled: true,
        approvedByParent: true,
        completedDates: [`${monthKey}-01`, `${monthKey}-02`, `${monthKey}-03`],
      },
      {
        id: 'routine-evening-clothes',
        title: 'Chuẩn bị đồ dùng ngày mai',
        period: 'evening',
        dueTime: '20:15',
        linkedTaskId: 'task-tomorrow-prep',
        reminderEnabled: true,
        approvedByParent: true,
        completedDates: [`${monthKey}-03`],
      },
    ],
    schoolSchedule: {
      cycleType: 'weekly',
      effectiveFrom: `${monthKey}-01`,
      effectiveTo: `${monthKey}-30`,
      prepReminderTime: '19:45',
      reminderEnabled: true,
      updatedAt: new Date().toISOString(),
      contentVersion: SEED_CONTENT_VERSION,
      customizedByParent: false,
      weeklyDays: [
        {
          dayOfWeek: 1,
          dayLabel: 'Thứ Hai',
          subjects: ['Chào cờ', 'Tiếng Việt', 'Toán', 'Đạo đức'],
          supplies: ['Sách Tiếng Việt', 'Sách Toán', 'Vở ô ly', 'Khăn quàng / Đồng phục chính khóa'],
          note: 'Đầu tuần bạn nhớ mặc đồng phục chỉnh tề nhé!',
        },
        {
          dayOfWeek: 2,
          dayLabel: 'Thứ Ba',
          subjects: ['Toán', 'Tiếng Việt', 'Tiếng Anh', 'Mỹ thuật'],
          supplies: ['Sách Toán & Tiếng Việt', 'Sách Tiếng Anh', 'Giấy vẽ A4', 'Hộp bút sáp màu'],
          note: 'Nhớ mang đủ hộp bút màu cho giờ Mỹ thuật.',
        },
        {
          dayOfWeek: 3,
          dayLabel: 'Thứ Tư',
          subjects: ['Tiếng Việt', 'Toán', 'Tự nhiên & Xã hội', 'Âm nhạc'],
          supplies: ['Sách Tiếng Việt', 'Sách Toán', 'Sách Tự nhiên & Xã hội', 'Thanh phách âm nhạc'],
          note: 'Kiểm tra thước kẻ và bút chì trong hộp bút.',
        },
        {
          dayOfWeek: 4,
          dayLabel: 'Thứ Năm',
          subjects: ['Toán', 'Tiếng Anh', 'Tin học', 'Thể dục'],
          supplies: ['Sách Toán', 'Sách Tiếng Anh', 'Đồng phục Thể dục', 'Giày thể thao & Bình nước'],
          note: 'Thứ Năm có tiết Thể dục, bạn nhớ chuẩn bị giày thể thao nhé!',
        },
        {
          dayOfWeek: 5,
          dayLabel: 'Thứ Sáu',
          subjects: ['Tiếng Việt', 'Toán', 'Hoạt động trải nghiệm', 'Sinh hoạt lớp'],
          supplies: ['Sách Tiếng Việt & Toán', 'Vở bài tập', 'Sổ liên lạc / Phiếu khen'],
          note: 'Cuối tuần mang bình nước và hộp bút về vệ sinh sạch sẽ.',
        },
        {
          dayOfWeek: 6,
          dayLabel: 'Thứ Bảy',
          subjects: ['Câu Lạc Bộ Vẽ sáng tạo', 'Đọc sách thư viện gia đình'],
          supplies: ['Tập vẽ phác thảo', 'Bút chì màu', 'Cuốn truyện yêu thích'],
          note: 'Ngày cuối tuần vui học nhẹ nhàng.',
        },
        {
          dayOfWeek: 0,
          dayLabel: 'Chủ Nhật',
          subjects: ['Dã ngoại gia đình', 'Ôn bài nhẹ nhàng'],
          supplies: ['Mũ rộng vành', 'Bình nước cá nhân'],
          note: 'Tối Chủ Nhật nhớ soạn cặp cho sáng Thứ Hai nhé!',
        },
      ],
      dateOverrides: [],
    },
    taskRuns: [
      {
        id: 'run-seed-1',
        taskId: 'task-backpack',
        routineId: 'routine-evening-backpack',
        dateKey: `${monthKey}-01`,
        startedAt: `${monthKey}-01T19:45:00.000Z`,
        completedStepIds: ['step-bp-1', 'step-bp-2', 'step-bp-3', 'step-bp-4', 'step-bp-5'],
        helpRequestedStepIds: [],
        status: 'completed',
        completedAt: `${monthKey}-01T19:50:00.000Z`,
        starsAwarded: 2,
      },
      {
        id: 'run-seed-2',
        taskId: 'task-study-desk',
        routineId: 'routine-afterschool-desk',
        dateKey: `${monthKey}-02`,
        startedAt: `${monthKey}-02T18:02:00.000Z`,
        completedStepIds: ['step-sd-1', 'step-sd-2', 'step-sd-3'],
        helpRequestedStepIds: [],
        status: 'completed',
        completedAt: `${monthKey}-02T18:10:00.000Z`,
        starsAwarded: 2,
      },
      {
        id: 'run-seed-3',
        taskId: 'task-toys',
        routineId: 'routine-afterschool-toys',
        dateKey: `${monthKey}-03`,
        startedAt: `${monthKey}-03T17:20:00.000Z`,
        completedStepIds: ['step-ty-1', 'step-ty-2', 'step-ty-3'],
        helpRequestedStepIds: [],
        status: 'completed',
        completedAt: `${monthKey}-03T17:30:00.000Z`,
        starsAwarded: 2,
      },
      {
        id: 'run-seed-4',
        taskId: 'task-tomorrow-prep',
        routineId: 'routine-evening-clothes',
        dateKey: `${monthKey}-03`,
        startedAt: `${monthKey}-03T20:14:00.000Z`,
        completedStepIds: ['step-tp-1', 'step-tp-2', 'step-tp-3'],
        helpRequestedStepIds: [],
        status: 'completed',
        completedAt: `${monthKey}-03T20:20:00.000Z`,
        starsAwarded: 2,
      },
      {
        id: 'run-seed-5',
        taskId: 'task-wash-hands',
        routineId: 'routine-morning-wash',
        dateKey: todayKey,
        startedAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        completedStepIds: ['step-wh-1', 'step-wh-2', 'step-wh-3'],
        helpRequestedStepIds: [],
        status: 'completed',
        completedAt: new Date(Date.now() - 3300 * 1000).toISOString(),
        starsAwarded: 2,
      },
    ],
    starLedger: [
      {
        id: 'star-seed-1',
        childId: 'child-minh-anh',
        dateKey: `${monthKey}-01`,
        monthKey,
        amount: 2,
        sourceType: 'task_completion',
        sourceId: 'task-backpack',
        idempotencyKey: `task_completion:task-backpack:${monthKey}-01`,
        title: 'Hoàn thành Chuẩn bị cặp sách',
        note: 'Mình tự xếp sách vở theo thời khóa biểu',
        createdAt: `${monthKey}-01T19:50:00.000Z`,
      },
      {
        id: 'star-seed-2',
        childId: 'child-minh-anh',
        dateKey: `${monthKey}-02`,
        monthKey,
        amount: 2,
        sourceType: 'task_completion',
        sourceId: 'task-study-desk',
        idempotencyKey: `task_completion:task-study-desk:${monthKey}-02`,
        title: 'Hoàn thành Dọn góc học tập',
        note: 'Mặt bàn sạch đẹp, ống bút gọn gàng',
        createdAt: `${monthKey}-02T18:10:00.000Z`,
      },
      {
        id: 'star-seed-3',
        childId: 'child-minh-anh',
        dateKey: `${monthKey}-02`,
        monthKey,
        amount: 2,
        sourceType: 'parent_encouragement',
        sourceId: 'parent-praise-1',
        idempotencyKey: `parent_encouragement:parent-praise-1:${monthKey}-02`,
        title: 'Ba mẹ khen bạn lễ phép & biết giúp đỡ',
        note: 'Tự giác lấy nước mời ông bà',
        createdAt: `${monthKey}-02T20:00:00.000Z`,
      },
      {
        id: 'star-seed-4',
        childId: 'child-minh-anh',
        dateKey: `${monthKey}-03`,
        monthKey,
        amount: 2,
        sourceType: 'task_completion',
        sourceId: 'task-toys',
        idempotencyKey: `task_completion:task-toys:${monthKey}-03`,
        title: 'Hoàn thành Dọn đồ chơi',
        note: 'Cất gọn khối xếp hình và thú bông',
        createdAt: `${monthKey}-03T17:30:00.000Z`,
      },
      {
        id: 'star-seed-5',
        childId: 'child-minh-anh',
        dateKey: `${monthKey}-03`,
        monthKey,
        amount: 2,
        sourceType: 'task_completion',
        sourceId: 'task-tomorrow-prep',
        idempotencyKey: `task_completion:task-tomorrow-prep:${monthKey}-03`,
        title: 'Hoàn thành Chuẩn bị đồ dùng ngày mai',
        note: 'Soạn sẵn quần áo đi học từ tối',
        createdAt: `${monthKey}-03T20:20:00.000Z`,
      },
      {
        id: 'star-seed-6',
        childId: 'child-minh-anh',
        dateKey: `${monthKey}-03`,
        monthKey,
        amount: 2,
        sourceType: 'story_reflection',
        sourceId: 'podcast-tich-chu',
        idempotencyKey: `story_reflection:podcast-tich-chu:${monthKey}-03`,
        title: 'Chia sẻ suy ngẫm sau giờ kể chuyện',
        note: 'Nghe truyện Cậu bé Tích Chu và trò chuyện cùng Buddy',
        createdAt: `${monthKey}-03T20:45:00.000Z`,
      },
      {
        id: 'star-seed-7',
        childId: 'child-minh-anh',
        dateKey: todayKey,
        monthKey,
        amount: 2,
        sourceType: 'task_completion',
        sourceId: 'task-wash-hands',
        idempotencyKey: `task_completion:task-wash-hands:${todayKey}`,
        title: 'Hoàn thành Rửa tay buổi sáng',
        note: 'Rửa tay đủ 3 bước sạch khỏe',
        createdAt: new Date().toISOString(),
      },
    ],
    rewards: [
      {
        id: 'reward-park',
        title: 'Đi công viên cuối tuần cùng ba mẹ',
        description: 'Cả nhà cùng đạp xe, dạo mát và chơi trò vận động ngoài trời ở công viên.',
        iconName: 'Trees',
        colorTheme: 'mint',
        approvedByParent: true,
        active: true,
      },
      {
        id: 'reward-book',
        title: 'Chọn & đọc 1 cuốn truyện tranh mới cùng mẹ',
        description: 'Bạn được chọn một cuốn sách thiếu nhi yêu thích và đọc cùng ba mẹ tối cuối tuần.',
        iconName: 'BookHeart',
        colorTheme: 'ice',
        approvedByParent: true,
        active: true,
      },
      {
        id: 'reward-baking',
        title: 'Làm bánh quy thơm lừng cùng gia đình',
        description: 'Cùng vào bếp nhào bột, tạo hình ngôi sao và nướng bánh quy bơ sữa.',
        iconName: 'Cookie',
        colorTheme: 'yellow',
        approvedByParent: true,
        active: true,
      },
      {
        id: 'reward-boardgame',
        title: 'Đêm hội Board-game cả nhà',
        description: 'Tối thứ Bảy cả nhà cùng chơi cờ cá ngựa, Uno hoặc ghép hình lớn.',
        iconName: 'Gamepad2',
        colorTheme: 'lavender',
        approvedByParent: true,
        active: true,
      },
      {
        id: 'reward-picnic',
        title: 'Bữa sáng dã ngoại đặc biệt',
        description: 'Chuẩn bị trái cây, bánh mì kẹp và thưởng thức bữa sáng cuối tuần ngoài sân.',
        iconName: 'Sun',
        colorTheme: 'peach',
        approvedByParent: true,
        active: true,
      },
      {
        id: 'reward-craft',
        title: 'Góc thủ công làm lồng đèn giấy',
        description: 'Cả nhà mình cùng cắt dán và trang trí đồ thủ công nhiều màu sắc.',
        iconName: 'Palette',
        colorTheme: 'ice',
        approvedByParent: true,
        active: true,
      },
    ],
    rewardSpins: [],
    stories: structuredClone(podcastStories),
    bedtimeStoryConfig: {
      bedtimeReminderTime: '20:30',
      tonightStoryId: 'podcast-tich-chu',
      scheduledByDate: {
        [todayKey]: 'podcast-tich-chu',
      },
      enablePostStoryQuestion: true,
      updatedAt: new Date().toISOString(),
    },
    growthTopics: [
      {
        id: 'journey-gratitude',
        slug: 'gratitude',
        stageOrder: 1,
        title: 'Lòng biết ơn',
        subtitle: 'Nhận ra và trân trọng những điều ấm áp quanh bạn mỗi ngày',
        landmarkName: 'Chặng 1 · Khu vườn Hướng Dương',
        themeColor: 'yellow',
        illustrationKey: 'schedule-check',
        starRewardPerExperience: 1,
        approvalStatus: 'approved',
        selectedByParent: true,
        isCurrentFocus: true,
        updatedAt: '2026-12-16T00:00:00.000Z',
        experiences: [
          {
            id: 'exp-gratitude-1',
            type: 'explore',
            typeLabel: 'Khám phá',
            title: 'Bữa cơm còn nóng',
            promptOrStory:
              'Linh về nhà, thấy bà vẫn ngồi chờ bên mâm cơm. Mẹ vừa xới cơm cho Linh, vừa xoa cổ tay mỏi.\nLinh định ăn ngay, rồi dừng lại. Em mời bà ăn cơm, kéo ghế cho bà và nói: “Con cảm ơn mẹ đã nấu cơm cho con.”\nMẹ mỉm cười. Linh nhận ra có rất nhiều điều nhỏ bé mà người thân vẫn âm thầm làm cho mình mỗi ngày.',
            buddySpeech:
              'Linh về nhà, thấy bà vẫn ngồi chờ bên mâm cơm. Mẹ vừa xới cơm cho Linh, vừa xoa cổ tay mỏi. Linh định ăn ngay, rồi dừng lại. Em mời bà ăn cơm, kéo ghế cho bà và nói: Con cảm ơn mẹ đã nấu cơm cho con. Mẹ mỉm cười. Linh nhận ra có rất nhiều điều nhỏ bé mà người thân vẫn âm thầm làm cho mình mỗi ngày.',
            buddyWarmFeedback:
              'Khi mình dừng lại một nhịp để nhận ra tình thương của bà và mẹ rồi nói lời cảm ơn, bữa cơm gia đình trở nên ấm áp hơn biết bao nhiêu!',
            status: 'not_explored',
          },
          {
            id: 'exp-gratitude-2',
            type: 'understand',
            typeLabel: 'Hiểu',
            title: 'Nếu là Linh, bạn muốn làm gì để bà và mẹ cảm thấy vui?',
            promptOrStory:
              'Nếu là Linh trong bữa cơm còn nóng ấy, bạn muốn chọn cách nào để bà và mẹ cảm thấy ấm lòng?',
            buddySpeech:
              'Nếu là Linh, bạn muốn làm gì để bà và mẹ cảm thấy vui? Bạn suy nghĩ rồi chọn cách bạn thấy hợp lý nhất nhé!',
            choices: [
              'Mời bà ăn cơm, kéo ghế cho bà và nói lời cảm ơn mẹ đã nấu bữa ăn ngon',
              'Ngồi vào ăn thật nhanh để sớm được ra phòng khách chơi tiếp',
              'Cảm ơn mẹ và phụ giúp thu dọn bát đũa sau khi cả nhà ăn xong',
            ],
            recommendedChoiceIndices: [0, 2],
            choiceFeedbacks: [
              'Ấm áp quá! Lời mời lễ phép và câu cảm ơn chân thành của bạn làm bà và mẹ vui suốt cả buổi tối đó!',
              'Mình hiểu lúc đói hay muốn chơi thì mình hay ăn vội. Bạn thử nghĩ xem, nếu trước khi ăn mình dành một chút để mời bà và cảm ơn mẹ thì bà và mẹ sẽ cảm thấy thế nào nhỉ?',
              'Tuyệt vời! Vừa biết nói lời cảm ơn, vừa sẵn lòng phụ giúp một việc nhỏ sau bữa cơm sẽ khiến mẹ đỡ mỏi tay hơn nhiều đó!',
            ],
            buddyWarmFeedback:
              'Mỗi lời cảm ơn chân thành hay một cử chỉ quan tâm nhỏ đều mang lại niềm vui lớn cho những người yêu thương mình.',
            status: 'not_explored',
          },
          {
            id: 'exp-gratitude-3',
            type: 'practice',
            typeLabel: 'Thực hành',
            title: 'Cảm ơn và làm một việc nhỏ giúp lại người ấy',
            promptOrStory:
              'Hôm nay, hãy cảm ơn một người đã giúp đỡ bạn và thử làm một việc nhỏ để giúp lại người ấy.',
            buddySpeech:
              'Hôm nay, hãy cảm ơn một người đã giúp đỡ bạn và thử làm một việc nhỏ để giúp lại người ấy nhé! Ví dụ như rót nước mời ông bà, xếp bát đũa phụ mẹ hoặc cảm ơn bạn cùng lớp.',
            actionSuggestion: 'Nói lời cảm ơn một người đã giúp bạn và làm một việc nhỏ giúp lại người ấy',
            buddyWarmFeedback:
              'Hoan hô! Hành động biết ơn hôm nay của bạn chắc chắn đã mang lại nụ cười thật ấm áp cho người nhận!',
            status: 'not_explored',
          },
          {
            id: 'exp-gratitude-4',
            type: 'share',
            typeLabel: 'Chia sẻ',
            title: 'Bạn đã cảm ơn ai? Người ấy cảm thấy thế nào?',
            promptOrStory:
              'Bạn đã cảm ơn ai hôm nay? Người ấy cảm thấy thế nào khi nghe lời cảm ơn và nhận sự giúp đỡ nhỏ của bạn?',
            buddySpeech:
              'Bạn đã cảm ơn ai? Người ấy cảm thấy thế nào? Kể cho Buddy nghe khoảnh khắc đáng nhớ hôm nay của bạn nhé!',
            choices: [
              'Mình đã cảm ơn mẹ hoặc bà, và mọi người mỉm cười rất vui',
              'Mình đã cảm ơn bố hoặc người thân và cùng giúp một việc nhỏ',
              'Mình đã cảm ơn bạn bè hoặc thầy cô và thấy trong lòng rất ấm áp',
            ],
            buddyWarmFeedback:
              'Cảm ơn bạn đã chia sẻ câu chuyện thật đẹp! Buddy rất vui khi được lắng nghe bạn.',
            status: 'not_explored',
          },
        ],
      },
      {
        id: 'journey-honesty',
        slug: 'honesty',
        stageOrder: 2,
        title: 'Trung thực',
        subtitle: 'Dũng cảm nói lời chân thật và cùng tìm cách sửa lại',
        landmarkName: 'Chặng 2 · Suối Pha Lê Trong Vắt',
        themeColor: 'ice',
        illustrationKey: 'pencil-case',
        starRewardPerExperience: 1,
        approvalStatus: 'approved',
        selectedByParent: true,
        isCurrentFocus: false,
        updatedAt: '2026-12-16T00:00:00.000Z',
        experiences: [
          {
            id: 'exp-honesty-1',
            type: 'explore',
            typeLabel: 'Khám phá',
            title: 'Vệt nước trên bàn',
            promptOrStory:
              'Khi với lấy cây bút, An vô tình làm đổ cốc nước. Nước bắt đầu chảy về phía những cuốn sách.\nMẹ bước vào. An định nói rằng chiếc cốc tự đổ, nhưng em dừng lại rồi nói: “Con làm đổ nước ạ. Con sẽ lau ngay.”\nMẹ đưa cho An một chiếc khăn. Hai mẹ con cùng lau bàn và cứu những cuốn sách.',
            buddySpeech:
              'Khi với lấy cây bút, An vô tình làm đổ cốc nước. Nước bắt đầu chảy về phía những cuốn sách. Mẹ bước vào. An định nói rằng chiếc cốc tự đổ, nhưng em dừng lại rồi nói: Con làm đổ nước ạ. Con sẽ lau ngay. Mẹ đưa cho An một chiếc khăn. Hai mẹ con cùng lau bàn và cứu những cuốn sách.',
            buddyWarmFeedback:
              'Khi mình bình tĩnh nói thật và cùng bắt tay sửa lại, mọi chuyện sẽ được giải quyết thật nhanh và lòng mình cũng nhẹ nhõm hơn nhiều!',
            status: 'not_explored',
          },
          {
            id: 'exp-honesty-2',
            type: 'understand',
            typeLabel: 'Hiểu',
            title: 'Nếu vô tình làm hỏng hoặc làm đổ một món đồ, bạn sẽ làm gì?',
            promptOrStory:
              'Nếu vô tình làm hỏng hoặc làm đổ một món đồ giống như bạn An, bạn sẽ chọn cách nào?',
            buddySpeech:
              'Nếu vô tình làm hỏng hoặc làm đổ một món đồ, bạn sẽ làm gì? Bạn thử suy nghĩ rồi chọn phương án của mình nhé!',
            choices: [
              'Định bảo là chiếc cốc tự đổ vì hơi lo mẹ sẽ không vui',
              'Nói thật với người lớn rằng mình lỡ tay làm đổ và lấy khăn lau ngay',
              'Nhận lỗi chân thành và nhờ mẹ hướng dẫn cách giữ sách vở khỏi bị ướt',
            ],
            recommendedChoiceIndices: [1, 2],
            choiceFeedbacks: [
              'Buddy hiểu cảm giác hơi lo lắng lúc lỡ tay làm đổ đồ. Bạn thử nghĩ xem, nếu mình nói là cốc tự đổ thì sau đó trong lòng mình có thoải mái không, và mẹ sẽ thấy thế nào nếu biết sự thật nhỉ?',
              'Thật đáng khen! Nói thật ngay và chủ động lau dọn giúp cứu được sách vở và khiến mẹ thêm tin tưởng bạn đó!',
              'Cách xử lý rất bình tĩnh và trung thực! Khi bạn nhận lỗi và hỏi cách sửa, người lớn sẽ luôn sẵn sàng hỗ trợ cùng bạn.',
            ],
            buddyWarmFeedback:
              'Dũng cảm nói thật và cùng tìm cách khắc phục giúp mọi người luôn tin cậy và yêu quý bạn.',
            status: 'not_explored',
          },
          {
            id: 'exp-honesty-3',
            type: 'practice',
            typeLabel: 'Thực hành',
            title: 'Thử nói thật và tìm cách sửa lại',
            promptOrStory:
              'Hôm nay, nếu có điều gì chưa làm đúng, hãy thử nói thật và tìm cách sửa lại.',
            buddySpeech:
              'Hôm nay, nếu có điều gì chưa làm đúng hoặc lỡ quên một việc nhỏ, bạn hãy thử nói thật với ba mẹ và cùng tìm cách sửa lại nhé!',
            actionSuggestion: 'Nói thật khi có việc làm chưa đúng và chủ động cùng tìm cách sửa lại',
            buddyWarmFeedback:
              'Bạn đã rất dũng cảm khi chọn sự trung thực! Trái tim mình thật nhẹ nhõm phải không nào?',
            status: 'not_explored',
          },
          {
            id: 'exp-honesty-4',
            type: 'share',
            typeLabel: 'Chia sẻ',
            title: 'Khi nói thật, bạn cảm thấy thế nào?',
            promptOrStory:
              'Khi nói thật về một việc mình làm chưa đúng, bạn cảm thấy thế nào?',
            buddySpeech:
              'Khi nói thật, bạn cảm thấy thế nào? Kể cho Buddy nghe cảm xúc chân thật của bạn nhé!',
            choices: [
              'Lúc đầu hơi hồi hộp nhưng nói ra rồi mình thấy nhẹ nhõm hơn nhiều',
              'Mình thấy vui vì được ba mẹ lắng nghe và cùng tìm cách sửa lại',
              'Mình cảm thấy tự tin và thoải mái khi không phải giấu giếm điều gì',
            ],
            buddyWarmFeedback:
              'Cảm ơn bạn đã chia sẻ thật lòng cùng Buddy! Trung thực là một sức mạnh rất đáng quý.',
            status: 'not_explored',
          },
        ],
      },
      {
        id: 'journey-courage',
        slug: 'courage',
        stageOrder: 3,
        title: 'Dũng cảm',
        subtitle: 'Thử từng bước nhỏ một và nhờ người lớn hỗ trợ khi cần',
        landmarkName: 'Chặng 3 · Cây Cầu Ánh Sao',
        themeColor: 'peach',
        illustrationKey: 'take-books',
        starRewardPerExperience: 1,
        approvalStatus: 'approved',
        selectedByParent: true,
        isCurrentFocus: false,
        updatedAt: '2026-12-16T00:00:00.000Z',
        experiences: [
          {
            id: 'exp-courage-1',
            type: 'explore',
            typeLabel: 'Khám phá',
            title: 'Viên đá đầu tiên',
            promptOrStory:
              'Trong công viên, Na nhìn con đường lát những viên đá thấp. Na muốn bước qua nhưng lại lo mình sẽ bước hụt.\nEm nhờ bố đứng cạnh, thử đặt một chân lên viên đá đầu tiên. Rồi Na bước thêm một bước nữa.\nKhi sang đến bên kia, Na mỉm cười. Em vẫn từng thấy lo, nhưng đã biết thử từng chút một và nhờ người lớn hỗ trợ khi cần.',
            buddySpeech:
              'Trong công viên, Na nhìn con đường lát những viên đá thấp. Na muốn bước qua nhưng lại lo mình sẽ bước hụt. Em nhờ bố đứng cạnh, thử đặt một chân lên viên đá đầu tiên. Rồi Na bước thêm một bước nữa. Khi sang đến bên kia, Na mỉm cười. Em vẫn từng thấy lo, nhưng đã biết thử từng chút một và nhờ người lớn hỗ trợ khi cần.',
            buddyWarmFeedback:
              'Dũng cảm không có nghĩa là không hề lo lắng, mà là dù hơi lo nhưng vẫn bình tĩnh thử từng bước nhỏ an toàn với sự đồng hành khi cần!',
            status: 'not_explored',
          },
          {
            id: 'exp-courage-2',
            type: 'understand',
            typeLabel: 'Hiểu',
            title: 'Khi muốn thử một điều mới nhưng còn lo lắng, bạn có thể làm gì?',
            promptOrStory:
              'Khi muốn thử một điều mới an toàn nhưng còn hơi lo lắng như bạn Na, bạn có thể chọn cách nào?',
            buddySpeech:
              'Khi muốn thử một điều mới nhưng còn lo lắng, bạn có thể làm gì? Bạn chọn cách phù hợp với mình nhé!',
            choices: [
              'Nhờ bố mẹ hoặc người lớn đứng cạnh hỗ trợ rồi thử bước nhỏ đầu tiên',
              'Hít thở chậm rãi, quan sát kỹ và thử từng chút một thay vì vội vàng',
              'Đứng nhìn từ xa một lúc rồi quyết định không thử nữa cho đỡ lo',
            ],
            recommendedChoiceIndices: [0, 1],
            choiceFeedbacks: [
              'Rất thông minh và an toàn! Nhờ người lớn đứng cạnh hỗ trợ giúp bạn tự tin hơn hẳn khi bắt đầu.',
              'Tuyệt vời! Chia thử thách thành những bước thật nhỏ sẽ giúp nỗi lo tan biến dần đó bạn!',
              'Mình hiểu khi còn lo lắng thì đứng nhìn từ xa là điều rất tự nhiên. Bạn thử nghĩ xem, nếu có người lớn đứng ngay bên cạnh nắm tay hỗ trợ, bạn có muốn thử bước nhỏ đầu tiên không nhỉ?',
            ],
            buddyWarmFeedback:
              'Thử từng bước nhỏ và biết nhờ người lớn hỗ trợ khi cần chính là lòng dũng cảm rất đáng yêu!',
            status: 'not_explored',
          },
          {
            id: 'exp-courage-3',
            type: 'practice',
            typeLabel: 'Thực hành',
            title: 'Thử bước nhỏ đầu tiên trong một việc an toàn',
            promptOrStory:
              'Chọn một việc an toàn mà bạn vẫn còn hơi ngại. Thử thực hiện bước nhỏ đầu tiên với sự hỗ trợ phù hợp.',
            buddySpeech:
              'Hôm nay bạn hãy chọn một việc an toàn mà mình còn hơi ngại, rồi thử thực hiện bước nhỏ đầu tiên với sự hỗ trợ của ba mẹ hoặc thầy cô nhé!',
            actionSuggestion: 'Thử bước nhỏ đầu tiên ở một việc an toàn mà bạn còn hơi ngại',
            buddyWarmFeedback:
              'Hoan hô! Chỉ cần dám thử bước nhỏ đầu tiên là bạn đã dũng cảm hơn hôm qua rất nhiều rồi!',
            status: 'not_explored',
          },
          {
            id: 'exp-courage-4',
            type: 'share',
            typeLabel: 'Chia sẻ',
            title: 'Điều gì đã giúp bạn tự tin hơn?',
            promptOrStory:
              'Khi thử bước nhỏ đầu tiên ấy, điều gì đã giúp bạn cảm thấy tự tin hơn?',
            buddySpeech:
              'Điều gì đã giúp bạn tự tin hơn? Kể cho Buddy nghe bí quyết của bạn nhé!',
            choices: [
              'Có ba mẹ hoặc người lớn đứng cạnh động viên và hỗ trợ mình',
              'Mình chia nhỏ việc ra và làm chậm từng bước một',
              'Sau khi thử bước đầu tiên, mình thấy không đáng lo như mình nghĩ',
            ],
            buddyWarmFeedback:
              'Bí quyết của bạn thật hay! Buddy chúc mừng sự tự tin ngày càng lớn của bạn nhé!',
            status: 'not_explored',
          },
        ],
      },
      {
        id: 'journey-sharing',
        slug: 'sharing',
        stageOrder: 4,
        title: 'Chia sẻ',
        subtitle: 'Cùng nhau thay phiên và sẻ chia niềm vui khi cả hai đều đồng ý',
        landmarkName: 'Chặng 4 · Đồi Cỏ Xanh Mát',
        themeColor: 'mint',
        illustrationKey: 'plush-friends',
        starRewardPerExperience: 1,
        approvalStatus: 'approved',
        selectedByParent: true,
        isCurrentFocus: false,
        updatedAt: '2026-12-16T00:00:00.000Z',
        experiences: [
          {
            id: 'exp-sharing-1',
            type: 'explore',
            typeLabel: 'Khám phá',
            title: 'Một hộp màu, hai bức tranh',
            promptOrStory:
              'Vy và Nam cùng muốn tô bầu trời, nhưng trong hộp chỉ còn một cây bút màu xanh. Vy muốn tô hết bức tranh của mình trước.\nThấy Nam đang ngồi chờ, Vy nghĩ một lúc rồi nói: “Chúng mình thay nhau tô nhé!”\nTrong khi Nam tô bầu trời, Vy chuyển sang tô những bông hoa. Chẳng bao lâu, cả hai bức tranh đều đầy màu sắc.',
            buddySpeech:
              'Vy và Nam cùng muốn tô bầu trời, nhưng trong hộp chỉ còn một cây bút màu xanh. Vy muốn tô hết bức tranh của mình trước. Thấy Nam đang ngồi chờ, Vy nghĩ một lúc rồi nói: Chúng mình thay nhau tô nhé! Trong khi Nam tô bầu trời, Vy chuyển sang tô những bông hoa. Chẳng bao lâu, cả hai bức tranh đều đầy màu sắc.',
            buddyWarmFeedback:
              'Khi mình nghĩ tới bạn bên cạnh và rủ nhau thay phiên thật vui vẻ, cả hai bức tranh đều trở nên rực rỡ hơn!',
            status: 'not_explored',
          },
          {
            id: 'exp-sharing-2',
            type: 'understand',
            typeLabel: 'Hiểu',
            title: 'Khi hai bạn cùng muốn sử dụng một món đồ, bạn sẽ làm gì?',
            promptOrStory:
              'Khi hai bạn cùng muốn dùng một cây bút màu hoặc món đồ chơi, bạn sẽ chọn cách nào?',
            buddySpeech:
              'Khi hai bạn cùng muốn sử dụng một món đồ, bạn sẽ làm gì? Bạn thử chọn cách mình muốn làm nhé!',
            choices: [
              'Cố gắng giữ để dùng hết phần của mình trước rồi mới đưa cho bạn',
              'Rủ bạn thay nhau sử dụng, trong lúc chờ mình làm phần khác trước',
              'Cùng bàn bạc với bạn chia lượt công bằng để cả hai đều vui',
            ],
            recommendedChoiceIndices: [1, 2],
            choiceFeedbacks: [
              'Bạn thử nghĩ xem, lúc ấy người bạn đang ngồi chờ bên cạnh có thể cảm thấy thế nào nhỉ? Nếu hai bạn thử thay phiên nhau thì giờ vẽ có vui hơn không?',
              'Cách của bạn giống hệt bạn Vy, rất tinh tế và vui vẻ! Không ai phải chờ lâu mà cả hai đều hoàn thành bức tranh.',
              'Tuyệt quá! Biết trò chuyện và bàn bạc chia lượt công bằng là kỹ năng hợp tác rất đáng khen đó bạn!',
            ],
            buddyWarmFeedback:
              'Thay phiên và sẻ chia khi cả hai cùng đồng ý giúp tình bạn thêm gắn kết và vui vẻ hơn.',
            status: 'not_explored',
          },
          {
            id: 'exp-sharing-3',
            type: 'practice',
            typeLabel: 'Thực hành',
            title: 'Chia sẻ hoặc thay phiên sử dụng một món đồ',
            promptOrStory:
              'Thử chia sẻ hoặc thay phiên sử dụng một món đồ với người khác khi cả hai đều đồng ý.',
            buddySpeech:
              'Hôm nay bạn hãy thử chia sẻ hoặc thay phiên sử dụng một món đồ dùng, bút màu hay đồ chơi với bạn bè hoặc anh chị em khi cả hai cùng đồng ý nhé!',
            actionSuggestion: 'Chia sẻ hoặc thay phiên dùng chung một món đồ khi cả hai cùng đồng ý',
            buddyWarmFeedback:
              'Tuyệt vời! Niềm vui khi được cùng chia sẻ luôn lớn hơn rất nhiều phải không bạn?',
            status: 'not_explored',
          },
          {
            id: 'exp-sharing-4',
            type: 'share',
            typeLabel: 'Chia sẻ',
            title: 'Bạn cảm thấy thế nào khi cùng chia sẻ với người khác?',
            promptOrStory:
              'Bạn cảm thấy thế nào khi cùng chia sẻ hoặc thay phiên sử dụng đồ dùng với người khác?',
            buddySpeech:
              'Bạn cảm thấy thế nào khi cùng chia sẻ với người khác? Kể cho Buddy nghe nhé!',
            choices: [
              'Cả hai cùng vui và trò chuyện rôm rả hơn hẳn',
              'Mình thấy ấm áp khi giúp bạn cũng có đồ dùng để làm cùng',
              'Mình nhận ra thay phiên nhau giúp việc chung xong rất nhanh',
            ],
            buddyWarmFeedback:
              'Trái tim biết sẻ chia của bạn thật đẹp! Buddy rất thích nghe câu chuyện này của bạn.',
            status: 'not_explored',
          },
        ],
      },
      {
        id: 'journey-responsibility',
        slug: 'responsibility',
        stageOrder: 5,
        title: 'Trách nhiệm',
        subtitle: 'Giữ lời hẹn và hoàn thành công việc mình đã nhận',
        landmarkName: 'Chặng 5 · Ngọn Hải Đăng Tin Cậy',
        themeColor: 'ice',
        illustrationKey: 'pack-books',
        starRewardPerExperience: 1,
        approvalStatus: 'approved',
        selectedByParent: true,
        isCurrentFocus: false,
        updatedAt: '2026-12-16T00:00:00.000Z',
        experiences: [
          {
            id: 'exp-resp-1',
            type: 'explore',
            typeLabel: 'Khám phá',
            title: 'Lời hẹn với hướng dương',
            promptOrStory:
              'Minh nhận nhiệm vụ chăm sóc một chậu hướng dương bên cửa sổ. Đến giờ chơi, Minh chợt nhớ lời hẹn của mình.\nEm kiểm tra đất trong chậu và thấy đất đã khô. Minh lấy bình nước, tưới vừa đủ rồi cất bình đúng chỗ.\nSau đó, em mới vui vẻ chạy ra chơi cùng các bạn.',
            buddySpeech:
              'Minh nhận nhiệm vụ chăm sóc một chậu hướng dương bên cửa sổ. Đến giờ chơi, Minh chợt nhớ lời hẹn của mình. Em kiểm tra đất trong chậu và thấy đất đã khô. Minh lấy bình nước, tưới vừa đủ rồi cất bình đúng chỗ. Sau đó, em mới vui vẻ chạy ra chơi cùng các bạn.',
            buddyWarmFeedback:
              'Nhớ lời hẹn và hoàn thành trọn vẹn việc đã nhận trước khi đi chơi giúp cây hướng dương luôn tươi tốt và mình chơi cũng thoải mái hơn!',
            status: 'not_explored',
          },
          {
            id: 'exp-resp-2',
            type: 'understand',
            typeLabel: 'Hiểu',
            title: 'Khi đã nhận một nhiệm vụ nhưng lại muốn đi chơi, bạn sẽ làm gì?',
            promptOrStory:
              'Khi đã nhận một nhiệm vụ như bạn Minh nhưng các bạn đang rủ đi chơi, bạn sẽ chọn cách nào?',
            buddySpeech:
              'Khi đã nhận một nhiệm vụ nhưng lại muốn đi chơi, bạn sẽ làm gì? Bạn chọn phương án của mình nhé!',
            choices: [
              'Hoàn thành xong nhiệm vụ đã nhận, cất đồ đúng chỗ rồi mới ra chơi cùng bạn',
              'Chạy đi chơi trước cho đã rồi tối về mới tính chuyện tưới cây sau',
              'Nhờ bạn đợi vài phút để mình tưới nước cho cây xong ngay rồi cùng chơi',
            ],
            recommendedChoiceIndices: [0, 2],
            choiceFeedbacks: [
              'Chững chạc quá! Làm xong phần việc mình đã nhận trước sẽ giúp bạn vui chơi thật thảnh thơi.',
              'Mình hiểu lúc bạn bè rủ chơi thì hào hứng lắm. Bạn thử nghĩ xem, nếu để quên đến tối thì chậu hướng dương đang khô đất sẽ thế nào nhỉ?',
              'Rất khéo léo! Nói rõ với bạn đợi vài phút để mình giữ đúng lời hẹn với nhiệm vụ vừa chu đáo vừa vui cho cả hai!',
            ],
            buddyWarmFeedback:
              'Giữ lời hẹn và hoàn thành việc đã nhận làm bạn trở thành một người bạn rất đáng tin cậy.',
            status: 'not_explored',
          },
          {
            id: 'exp-resp-3',
            type: 'practice',
            typeLabel: 'Thực hành',
            title: 'Hoàn thành một công việc đã nhận trước giờ hẹn',
            promptOrStory:
              'Chọn một công việc bạn đã nhận và cố gắng hoàn thành trước thời gian đã hẹn.',
            buddySpeech:
              'Hôm nay bạn hãy chọn một công việc mình đã nhận và cố gắng hoàn thành trước thời gian đã hẹn, rồi cất đồ dùng gọn gàng đúng chỗ nhé!',
            actionSuggestion: 'Hoàn thành một công việc đã nhận trước thời gian đã hẹn',
            buddyWarmFeedback:
              'Hoan hô! Bạn đã giữ đúng lời hẹn và hoàn thành công việc thật có trách nhiệm!',
            status: 'not_explored',
          },
          {
            id: 'exp-resp-4',
            type: 'share',
            typeLabel: 'Chia sẻ',
            title: 'Bạn đã hoàn thành nhiệm vụ nào hôm nay?',
            promptOrStory:
              'Bạn đã hoàn thành nhiệm vụ nào hôm nay trước thời gian đã hẹn? Kể cho Buddy nghe nhé!',
            buddySpeech:
              'Bạn đã hoàn thành nhiệm vụ nào hôm nay? Chia sẻ cùng Buddy để mình chúc mừng bạn nha!',
            choices: [
              'Mình đã tự chuẩn bị cặp sách hoặc dọn bàn học trước giờ hẹn',
              'Mình đã chăm sóc cây, cất đồ chơi hoặc làm việc nhà đã nhận',
              'Mình đã làm xong bài tập rồi mới đi chơi và thấy rất thoải mái',
            ],
            buddyWarmFeedback:
              'Buddy rất tự hào về tinh thần trách nhiệm và sự đáng tin cậy của bạn!',
            status: 'not_explored',
          },
        ],
      },
      {
        id: 'journey-perseverance',
        slug: 'perseverance',
        stageOrder: 6,
        title: 'Kiên trì',
        subtitle: 'Bình tĩnh quan sát, đổi cách làm và thử lại từng bước',
        landmarkName: 'Chặng 6 · Đỉnh Đồi Kiến Nhỏ',
        themeColor: 'lavender',
        illustrationKey: 'building-blocks',
        starRewardPerExperience: 1,
        approvalStatus: 'approved',
        selectedByParent: true,
        isCurrentFocus: false,
        updatedAt: '2026-12-16T00:00:00.000Z',
        experiences: [
          {
            id: 'exp-pers-1',
            type: 'explore',
            typeLabel: 'Khám phá',
            title: 'Tòa tháp nghiêng',
            promptOrStory:
              'Bông vừa đặt khối gỗ cuối cùng thì tòa tháp đổ xuống. Lần thứ hai, tòa tháp vẫn bị nghiêng.\nBông hơi buồn nhưng em ngồi xuống quan sát. Em phát hiện một khối gỗ nhỏ nằm dưới đáy.\nBông đổi vị trí các khối gỗ, đặt những khối lớn hơn ở phía dưới rồi thử lại. Lần này, tòa tháp đứng vững.',
            buddySpeech:
              'Bông vừa đặt khối gỗ cuối cùng thì tòa tháp đổ xuống. Lần thứ hai, tòa tháp vẫn bị nghiêng. Bông hơi buồn nhưng em ngồi xuống quan sát. Em phát hiện một khối gỗ nhỏ nằm dưới đáy. Bông đổi vị trí các khối gỗ, đặt những khối lớn hơn ở phía dưới rồi thử lại. Lần này, tòa tháp đứng vững.',
            buddyWarmFeedback:
              'Khi một lần thử chưa thành công, bình tĩnh quan sát để tìm lý do và thử lại theo cách mới chính là bí quyết của lòng kiên trì!',
            status: 'not_explored',
          },
          {
            id: 'exp-pers-2',
            type: 'understand',
            typeLabel: 'Hiểu',
            title: 'Khi đã thử nhiều lần mà vẫn chưa thành công, bạn có thể làm gì tiếp theo?',
            promptOrStory:
              'Khi đã thử nhiều lần mà tòa tháp vẫn đổ hoặc bài vẫn chưa xong như bạn Bông, bạn có thể làm gì tiếp theo?',
            buddySpeech:
              'Khi đã thử nhiều lần mà vẫn chưa thành công, bạn có thể làm gì tiếp theo? Bạn chọn cách phù hợp nhé!',
            choices: [
              'Đẩy hết các khối gỗ sang một bên và dừng lại ngay vì thấy nản quá',
              'Ngồi xuống quan sát xem vì sao bị nghiêng rồi đổi sang một cách xếp khác',
              'Nghỉ một nhịp cho bình tĩnh rồi nhờ người khác gợi ý thêm một mẹo nhỏ',
            ],
            recommendedChoiceIndices: [1, 2],
            choiceFeedbacks: [
              'Tháp đổ hai lần liền làm mình hơi buồn là điều rất dễ hiểu. Bạn thử nghĩ xem, nếu mình nghỉ một chút rồi nhìn kỹ phần chân tháp xem có gì khác lạ không thì sao nhỉ?',
              'Quá thông minh! Quan sát kỹ để tìm ra nguyên nhân rồi đổi cách làm giúp lần thử sau vững vàng hơn nhiều đó!',
              'Rất hay! Biết nghỉ lấy lại bình tĩnh và hỏi thêm gợi ý cũng là một cách kiên trì đầy khôn ngoan.',
            ],
            buddyWarmFeedback:
              'Kiên trì không chỉ là lặp lại giống hệt nhau, mà còn là biết quan sát, rút kinh nghiệm và thử một cách mới!',
            status: 'not_explored',
          },
          {
            id: 'exp-pers-3',
            type: 'practice',
            typeLabel: 'Thực hành',
            title: 'Thử lại bằng cách khác hoặc nhờ gợi ý',
            promptOrStory:
              'Chọn một việc bạn chưa làm được. Thử lại bằng một cách khác hoặc nhờ người khác gợi ý.',
            buddySpeech:
              'Hôm nay bạn hãy chọn một việc mà mình từng thấy hơi khó hoặc chưa làm được. Thử quan sát kỹ, làm lại bằng một cách khác hoặc nhờ ba mẹ gợi ý thêm nhé!',
            actionSuggestion: 'Thử lại một việc chưa làm được bằng cách khác hoặc nhờ thêm gợi ý',
            buddyWarmFeedback:
              'Tuyệt vời! Bạn đã kiên trì quan sát và không bỏ cuộc, Buddy cổ vũ bạn thật nhiệt tình!',
            status: 'not_explored',
          },
          {
            id: 'exp-pers-4',
            type: 'share',
            typeLabel: 'Chia sẻ',
            title: 'Bạn đã thay đổi điều gì trong lần thử tiếp theo?',
            promptOrStory:
              'Bạn đã thay đổi điều gì trong lần thử tiếp theo để mọi thứ tốt hơn?',
            buddySpeech:
              'Bạn đã thay đổi điều gì trong lần thử tiếp theo? Kể cho Buddy nghe phát hiện thú vị của bạn nhé!',
            choices: [
              'Mình làm chậm lại và sắp xếp lại thứ tự từng bước từ đầu',
              'Mình đã quan sát kỹ chỗ dễ sai và sửa lại ở lần thử tiếp theo',
              'Mình đã nhờ người thân gợi ý một mẹo nhỏ rồi tự thử lại thành công',
            ],
            buddyWarmFeedback:
              'Phát hiện của bạn thật đáng khen! Cứ kiên trì như vậy thì việc khó cũng sẽ dần trở nên quen thuộc.',
            status: 'not_explored',
          },
        ],
      },
      {
        id: 'journey-kindness',
        slug: 'kindness',
        stageOrder: 7,
        title: 'Nhân ái',
        subtitle: 'Quan sát xung quanh và trao cử chỉ ấm áp, an toàn trong khả năng của mình',
        landmarkName: 'Chặng 7 · Thung Lũng Nắng Ấm',
        themeColor: 'peach',
        illustrationKey: 'sort-books',
        starRewardPerExperience: 1,
        approvalStatus: 'approved',
        selectedByParent: true,
        isCurrentFocus: false,
        updatedAt: '2026-12-16T00:00:00.000Z',
        experiences: [
          {
            id: 'exp-kind-1',
            type: 'explore',
            typeLabel: 'Khám phá',
            title: 'Đi chung dưới một chiếc ô',
            promptOrStory:
              'Trời vừa đổ mưa, Mai nhìn thấy một bà cụ đang đứng bên đường với giỏ trái cây. Mai đang đi cùng mẹ.\nEm hỏi bà: “Bà có muốn đi chung ô với cháu không ạ?”\nBà mỉm cười và gật đầu. Mai và mẹ cùng che ô cho bà đến nơi có mái hiên.',
            buddySpeech:
              'Trời vừa đổ mưa, Mai nhìn thấy một bà cụ đang đứng bên đường với giỏ trái cây. Mai đang đi cùng mẹ. Em hỏi bà: Bà có muốn đi chung ô với cháu không ạ? Bà mỉm cười và gật đầu. Mai và mẹ cùng che ô cho bà đến nơi có mái hiên.',
            buddyWarmFeedback:
              'Khi mình biết quan sát xung quanh và cùng người lớn giúp đỡ một cách lịch sự, an toàn, cơn mưa lạnh cũng trở nên thật ấm áp!',
            status: 'not_explored',
          },
          {
            id: 'exp-kind-2',
            type: 'understand',
            typeLabel: 'Hiểu',
            title: 'Khi thấy một người đang cần giúp đỡ, bạn có thể làm gì?',
            promptOrStory:
              'Khi đi cùng người lớn hoặc ở trường và thấy một người đang cần giúp đỡ, bạn có thể làm gì?',
            buddySpeech:
              'Khi thấy một người đang cần giúp đỡ, bạn có thể làm gì? Bạn chọn cách vừa nhân ái vừa an toàn nhé!',
            choices: [
              'Lịch sự hỏi thăm và cùng người lớn hỗ trợ trong khả năng an toàn của mình',
              'Nhặt giúp món đồ bị rơi hoặc mở cửa giữ nhẹ cho người đang bận tay',
              'Đi thẳng qua vì ngại nói chuyện và nghĩ chắc sẽ có người khác giúp',
            ],
            recommendedChoiceIndices: [0, 1],
            choiceFeedbacks: [
              'Ấm áp và rất an toàn! Biết hỏi thăm lễ phép và đồng hành cùng người lớn giúp đỡ người khác thật đáng quý.',
              'Đáng yêu quá! Những hành động vừa sức như giữ cửa hay nhặt giúp đồ rơi luôn mang lại niềm vui bất ngờ cho mọi người.',
              'Đôi khi mình hơi ngại mở lời cũng là điều bình thường thôi. Bạn thử nghĩ xem, nếu mình có mẹ đi cùng bên cạnh, một câu hỏi thăm nhẹ nhàng có giúp bà cụ đỡ ướt mưa không nhỉ?',
            ],
            buddyWarmFeedback:
              'Lòng nhân ái bắt đầu từ sự quan sát dịu dàng và hành động giúp đỡ phù hợp, an toàn.',
            status: 'not_explored',
          },
          {
            id: 'exp-kind-3',
            type: 'practice',
            typeLabel: 'Thực hành',
            title: 'Thực hiện một việc tốt phù hợp và an toàn',
            promptOrStory:
              'Quan sát những người xung quanh và thực hiện một việc tốt phù hợp, an toàn trong khả năng của mình.',
            buddySpeech:
              'Hôm nay bạn hãy thử quan sát những người xung quanh ở nhà hoặc ở lớp, rồi thực hiện một việc tốt nhỏ thật phù hợp và an toàn trong khả năng của mình nhé!',
            actionSuggestion: 'Thực hiện một việc tốt vừa sức, an toàn cho người xung quanh',
            buddyWarmFeedback:
              'Trái tim nhân ái của bạn đã gieo thêm một tia nắng ấm áp cho ngày hôm nay rồi đó!',
            status: 'not_explored',
          },
          {
            id: 'exp-kind-4',
            type: 'share',
            typeLabel: 'Chia sẻ',
            title: 'Bạn đã giúp ai và người ấy phản ứng thế nào?',
            promptOrStory:
              'Bạn đã giúp ai hôm nay và người ấy đã phản ứng thế nào?',
            buddySpeech:
              'Bạn đã giúp ai và người ấy phản ứng thế nào? Kể cho Buddy nghe khoảnh khắc ấm áp đó nhé!',
            choices: [
              'Mình đã giúp người thân trong nhà và nhận lại nụ cười thật tươi',
              'Mình đã giúp một người bạn ở lớp và hai đứa càng thân nhau hơn',
              'Mình cùng ba mẹ giúp một việc nhỏ cho hàng xóm và thấy rất vui',
            ],
            buddyWarmFeedback:
              'Buddy cảm nhận được hơi ấm thật dịu dàng từ việc tốt bạn vừa kể!',
            status: 'not_explored',
          },
        ],
      },
      {
        id: 'journey-independence',
        slug: 'independence',
        stageOrder: 8,
        title: 'Tự lập',
        subtitle: 'Tự thử làm, hỏi cách thực hiện khi vướng rồi tự tay hoàn thành',
        landmarkName: 'Chặng 8 · Ngôi Nhà Trên Cây Tự Chủ',
        themeColor: 'mint',
        illustrationKey: 'clothes-ready',
        starRewardPerExperience: 1,
        approvalStatus: 'approved',
        selectedByParent: true,
        isCurrentFocus: false,
        updatedAt: '2026-12-16T00:00:00.000Z',
        experiences: [
          {
            id: 'exp-ind-1',
            type: 'explore',
            typeLabel: 'Khám phá',
            title: 'Đôi giày buổi sáng',
            promptOrStory:
              'Buổi sáng, Bin tự mang giày để chuẩn bị đi học. Một bên dây giày bị rối.\nBin thử gỡ nhưng chưa được, em nhờ mẹ chỉ cho cách tìm đầu dây.\nSau khi mẹ hướng dẫn, Bin tự kéo hai đầu dây và thử buộc lại. Cuối cùng, em tự hoàn thành đôi giày của mình.',
            buddySpeech:
              'Buổi sáng, Bin tự mang giày để chuẩn bị đi học. Một bên dây giày bị rối. Bin thử gỡ nhưng chưa được, em nhờ mẹ chỉ cho cách tìm đầu dây. Sau khi mẹ hướng dẫn, Bin tự kéo hai đầu dây và thử buộc lại. Cuối cùng, em tự hoàn thành đôi giày của mình.',
            buddyWarmFeedback:
              'Tự thử làm trước, nhờ người lớn chỉ cách khi gặp chỗ khó rồi tự tay hoàn thành chính là tinh thần tự lập thật tuyệt vời!',
            status: 'not_explored',
          },
          {
            id: 'exp-ind-2',
            type: 'understand',
            typeLabel: 'Hiểu',
            title: 'Khi gặp một việc chưa biết làm, bạn sẽ bắt đầu như thế nào?',
            promptOrStory:
              'Khi gặp một việc chưa biết làm như sợi dây giày bị rối của bạn Bin, bạn sẽ bắt đầu như thế nào?',
            buddySpeech:
              'Khi gặp một việc chưa biết làm, bạn sẽ bắt đầu như thế nào? Bạn chọn cách của mình nhé!',
            choices: [
              'Đưa ngay đôi giày nhờ mẹ làm giúp hết từ đầu đến cuối cho nhanh',
              'Tự thử làm trước, nếu vướng thì nhờ người lớn chỉ cách rồi tự tay hoàn thành',
              'Quan sát cách người lớn hướng dẫn từng bước nhỏ rồi tự thực hành lại',
            ],
            recommendedChoiceIndices: [1, 2],
            choiceFeedbacks: [
              'Buổi sáng đôi lúc mình hay vội nên muốn nhờ mẹ làm hộ cho nhanh. Bạn thử nghĩ xem, nếu nhờ mẹ chỉ cho mẹo nhỏ rồi tự buộc lấy thì lần sau mình sẽ thấy tự hào thế nào nhỉ?',
              'Tuyệt vời! Bạn giống hệt bạn Bin: biết tự thử sức, biết hỏi cách làm và tự tay hoàn thành việc của mình!',
              'Cách học rất chủ động! Quan sát từng bước nhỏ rồi tự làm lại giúp đôi tay bạn ngày càng khéo léo hơn.',
            ],
            buddyWarmFeedback:
              'Mỗi lần bạn học thêm cách tự làm một việc cá nhân, bạn lại trưởng thành và tự tin hơn một chút!',
            status: 'not_explored',
          },
          {
            id: 'exp-ind-3',
            type: 'practice',
            typeLabel: 'Thực hành',
            title: 'Tự làm một việc phù hợp với khả năng của bạn',
            promptOrStory:
              'Hôm nay, hãy tự thực hiện một việc phù hợp với khả năng mà thường ngày người lớn vẫn làm giúp bạn.',
            buddySpeech:
              'Hôm nay bạn hãy thử tự làm một việc phù hợp với khả năng của mình mà thường ngày người lớn vẫn hay làm giúp nhé, như mang giày, gấp quần áo hoặc soạn bình nước!',
            actionSuggestion: 'Tự thực hiện một việc phù hợp khả năng mà thường ngày người lớn vẫn làm giúp',
            buddyWarmFeedback:
              'Chúc mừng bạn! Tự tay hoàn thành công việc của mình mang lại cảm giác thật tự hào phải không nào?',
            status: 'not_explored',
          },
          {
            id: 'exp-ind-4',
            type: 'share',
            typeLabel: 'Chia sẻ',
            title: 'Việc nào bạn đã có thể tự làm tốt hơn?',
            promptOrStory:
              'Việc nào bạn đã có thể tự làm tốt hơn sau lần thực hành hôm nay?',
            buddySpeech:
              'Việc nào bạn đã có thể tự làm tốt hơn? Kể cho Buddy nghe để mình khen đôi tay khéo léo của bạn nhé!',
            choices: [
              'Mình đã tự mang giày, buộc dây hoặc chuẩn bị đồng phục gọn gàng hơn',
              'Mình đã tự chuẩn bị cặp sách và đồ dùng học tập cho ngày mai',
              'Mình đã tự dọn gọn góc học tập hoặc đồ chơi mà không cần làm hộ',
            ],
            buddyWarmFeedback:
              'Bạn đã tiến một bước thật dài trên hành trình tự lập! Buddy luôn vui khi đồng hành cùng bạn.',
            status: 'not_explored',
          },
        ],
      },
    ],
    growthLogs: [],
    parentApprovals: [
      {
        id: 'approval-init-1',
        targetType: 'task',
        targetId: 'task-backpack',
        status: 'approved',
        reviewedBy: 'Phụ huynh Minh Anh',
        reviewedAt: '2026-11-01T08:00:00.000Z',
        notes: 'Đã duyệt 5 bước chuẩn bị cặp sách với tranh minh họa Warm Storybook.',
      },
      {
        id: 'approval-init-2',
        targetType: 'journey',
        targetId: 'journey-gratitude',
        status: 'approved',
        reviewedBy: 'Phụ huynh Minh Anh',
        reviewedAt: '2026-11-01T08:05:00.000Z',
        notes: 'Đã duyệt chủ đề Hành trình: Lòng biết ơn.',
      },
    ],
    chatHistory: [
      {
        id: 'msg-welcome-1',
        role: 'buddy',
        text: 'Chào Minh Anh! Mình là Buddy – người bạn đồng hành luôn sẵn sàng trò chuyện cùng bạn đây. Khi nào cần hướng dẫn chuẩn bị cặp sách, mở bản đồ Hành trình hay nghe kể chuyện, bạn cứ chạm vào mình nhé!',
        createdAt: new Date().toISOString(),
        mode: 'gemini-live',
      },
    ],
    parentSettings: {
      dailyScreenLimitMinutes: 30,
      bedtimeQuietHour: '21:00',
      requireParentConfirmationForRewards: true,
      allowVoiceInput: true,
      demoPasscode: '1234',
    },
  };
}
