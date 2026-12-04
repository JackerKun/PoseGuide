import { hashString } from '../search/scorer.js';

function shot(title, shotType, posture, direction, check) {
  return { title, shotType, posture, direction, check };
}

const shots = {
  portrait: [
    shot('转肩平视','half','standing','双脚错开半步，肩微转，目光回到镜头高度。','眼神和偏转的肩线同时清楚。'),
    shot('低眼整理袖口','threeQuarter','standing','右手轻碰袖扣，眼睛看向手指，保留空着的左手。','眼神朝手，袖口和手腕有轮廓。'),
    shot('坐姿向光','half','sitting','坐在凳边，膝盖斜向一边，前臂松落，脸朝亮处。','两肩放松，手和衣料轮廓能分辨。'),
    shot('扶边回望','threeQuarter','leaning','手轻扶可承重的边沿，身体放松，从远处回望。','手不坍下，面孔不被肩遮住。'),
    shot('走一步停住','full','walking','向前走一小步，接着原来的节奏看向一侧。','脚在画面内，动作像从步伐中发生。'),
    shot('平静近照','closeup','standing','缓慢呼气，下巴回落一点，在近侧眼睛停一下。','眼部清楚，表情与呼吸同步放松。'),
    shot('让出空位','full','standing','将人移到画幅一侧，双手垂落，只让一侧脚尖偏转。','留白方向和人物视线相呼应。'),
    shot('交叠手臂','half','standing','一只手握另一只前臂，松开手腕，侧看画外。','肩颈线条可辨，手臂的前后层次清楚。'),
    shot('倚窗短停','half','leaning','用肩而非手肘靠着稳定平面，眼睛看向窗外一个固定点。','颈部舒展，窗光边界有渐变。'),
    shot('向前探身','threeQuarter','sitting','脚下踩稳，腰背伸直，身体轻轻向前，手自然落在腿上。','手的朝向与脸部光向相容。')
  ],
  dynamic: [
    shot('侧步起拍','full','walking','先试走路线，第一只脚迈出时让肩和手臂自然跟随。','画面保留起步脚和行进方向。'),
    shot('回头瞬间','threeQuarter','walking','走向一处标记，听到提示再回头，不改变脚步节奏。','回头时的颈线和上身方向清楚。'),
    shot('抬手转身','full','standing','先转肩，随后抬手划半圈，手腕保持柔软。','手与头部之间有可辨空隙。'),
    shot('向侧面伸展','full','standing','重心落在一只脚上，另一步点地，双手向两边展开。','两臂朝向与身体重心一致。'),
    shot('短距离轻跳','full','jumping','确认地面平坦，试一次低幅度轻跳，落地时缓冲。','起脚、落点和伸展方向都留在安全区域。'),
    shot('弓步推开','threeQuarter','standing','两脚前后站稳，以手掌向外做慢推动作。','推手的方向清楚，脚下借力可见。'),
    shot('下沉再起身','full','squatting','浅蹲后起身，手轻触膝盖再松开。','至少一帧保留腰背、手和膝部轮廓。'),
    shot('向同伴响应用手','half','standing','请同伴从画外给一个简短提示，捕捉主体快速回手的动作。','动作起因能从目光或手的方向看出。'),
    shot('掠过背景横线','full','walking','沿地面上一条线走过，保持步幅，给行进前方留空间。','人物与背景线条的方向形成明确关系。'),
    shot('停止后的呼吸','half','standing','完成短动作后原地停住，让双手自然回落。','眼神或者手仍能交代刚才结束的动作。')
  ],
  environment: [
    shot('环境先入画','full','standing','先选择交代场地的线条，再让人在侧方站定。','只看背景和站位也能辨认地点。'),
    shot('穿过画面','full','walking','让人经过两条不同明暗的线，由亮处走向暗处。','动作动线从一侧延伸到另一侧。'),
    shot('带道具入场','threeQuarter','walking','主体拿着与现场相关的小物走近，目光放在实际任务上。','物件和所在空间的用途能读出来。'),
    shot('从门洞取景','threeQuarter','standing','把主体放在门口或两条竖线之间，手自然垂下。','外框不遮脸，也不切断主要肢体。'),
    shot('倚靠场地边沿','threeQuarter','leaning','让人接触一处稳固平面，手肘松放，视线看向后方。','人与表面的接触明确，身体不被背景吞没。'),
    shot('近处动作中景','half','standing','保留人物正在使用的物件和局部背景，靠近做一张。','背景还能交代动作为什么在这里发生。'),
    shot('在低位观察','full','sitting','让人坐在可用的稳定座位，把空间从地面引向肩和脸。','脚、椅和后方线条有清楚分层。'),
    shot('远景留出方向','full','standing','后退一段，把人缩小，给她正在看的方向预留空间。','地点特征明确，人物位置仍一眼找得到。'),
    shot('停在明暗交界','half','standing','让人站在光影过渡处，试着偏肩朝向光侧。','轮廓清楚并且环境光源位置可推断。'),
    shot('从近景后观察','threeQuarter','standing','借一处与地点有关的物件挡住画面边沿，保留干净的脸部。','前景与人物之间有距离且不抢视线。')
  ],
  detail: [
    shot('睫毛轮廓','closeup','standing','让眼睛看向一侧的柔光，从眼角方向找睫毛的暗线。','前排或后排睫毛有一处明确焦点。'),
    shot('眸中反射','closeup','standing','把窗或小反光板移动到眼神能接住它的位置。','眼神反射图形清楚且不过曝。'),
    shot('指尖触感','detail','sitting','指尖轻触一面棉布，沿皮肤和织物交界缓慢移动焦点。','指尖和纹理交点处清楚。'),
    shot('指节弧线','detail','sitting','用另一只手托住指尖，斜侧取关节的缓坡。','光线能交代手指的层次。'),
    shot('皮肤光斑','closeup','standing','用柔光沿颊骨扫过，头稍稍朝离开光源的一侧。','皮肤纹理与亮度缓变都能保留。'),
    shot('薄布和手背','detail','sitting','用细布掩到手背中间，维持焦面沿着两种纹理。','前后两种材质可以区分。'),
    shot('发丝与耳廓','closeup','standing','让人侧身，将耳后发丝慢慢放下，稳定取焦。','发丝有边缘，耳廓形状不被掩没。'),
    shot('袖口末端','detail','sitting','抬一侧手腕，保持袖口和手背同在窄景深里。','衣物和皮肤至少各有一处清楚。'),
    shot('侧脸阴影线','closeup','standing','将脸缓慢转到仅有侧线被照亮，观测鼻尖到下颌的曲线。','焦点不要从侧线跳到后景。'),
    shot('有纹理的工作瞬间','detail','sitting','拿起一个日常小工具并停住两秒，拍清握持部位。','手的做法与触点清晰。')
  ],
  composite: [
    shot('轮廓只留一条','half','standing','先在素光下拍一张清楚侧脸，为后置影像留空白。','主轮廓连续，后层有明确进入的空位。'),
    shot('前景遮一角','threeQuarter','standing','让一小片透明物或软纱在画幅边沿，与脸保持距离。','遮挡增强深度，关键五官仍清楚。'),
    shot('走向光处','full','walking','从较暗侧向发光标记走两步，比较停住与经过的画面。','柔化的方向和走路的方向一致。'),
    shot('静止与软边','half','sitting','一手停在膝上，让另一只手慢慢抬起，留下清楚与柔化的对照。','相同光向下仍能辨认静止点。'),
    shot('背景停在原位','full','standing','拍一张无遮挡的背景，下一张把人放回预先标记的位置。','合成或比较时，墙角和竖线对得齐。'),
    shot('上下分层','threeQuarter','standing','把主体重心放在下方，上方留给光纹或另一层深度。','上部信息衬托人物，主次清楚。'),
    shot('在边缘转身','threeQuarter','walking','走到构图左侧时转身，沿光斜着动，再拍一张清楚对照。','模糊或第二层不会割断主要轮廓。'),
    shot('手与影的间隔','half','standing','让手离脸一个手掌距离，在一处固定光中保持清楚边线。','手和眼之间有独立的空隙。'),
    shot('隔着一层窗','half','leaning','在窗前留出距离，观察画面边沿是否有可用反射和虚化。','脸部和反射各有可读位置。'),
    shot('明暗轮换','threeQuarter','standing','先拍在较明区域的人，第二次移向过渡区域，保持机位。','可以确认多个亮度位置对主题的作用。')
  ],
  fixed: [
    shot('正面基准','half','standing','脚放在预设地标，背直但不僵，双肩自然朝向镜头。','以后各张的眼位和肩线可对齐。'),
    shot('目光略向左','half','standing','保留脚和肩的位置，只让眼睛向镜头左侧看。','画幅、照度和其他部位与基准一致。'),
    shot('目光略向右','half','standing','保持朝向，只把目光移到右侧相同距离的点。','能看到眼神变了，其他变量仍可比较。'),
    shot('呼气后的表情','half','standing','先自然吸气，然后在呼气末尾拍下来。','脸部微变化可辨，曝光和位置保持一致。'),
    shot('低下半指下巴','half','standing','只把下巴降低极小角度，仍看镜头。','鼻颊光没有被大幅改变，左右高度统一。'),
    shot('自然下垂的手','half','standing','固定拍摄框，把手自然放在身体前低处，轻松张开。','背景和取景不变，手姿是观察对象。'),
    shot('握住日常物','half','standing','在相同位置用空手和持日常物的姿势各拍一张。','道具与衣服和面孔分开。'),
    shot('指尖轻收','half','standing','以同一高度收拢手指，保留完整眼神和肩线。','对照图只突出指尖变化。'),
    shot('闻声未转','half','standing','从正面架位给一处轻声提示，在被摄者尚未转肩时拍。','能分辨反应与既定姿势的微妙区别。'),
    shot('回到记录点','half','standing','让人走开再站回同一点，比较回来的自然姿势。','与第一张相比仍能使用相同位置、裁切和颜色。')
  ],
  form: [
    shot('单侧重心','full','standing','将重心落在一只脚上，让另一只脚只轻轻触地。','主体剪影与站姿达成平衡。'),
    shot('手臂离开躯干','threeQuarter','standing','缓缓抬肘直到手臂与躯干之间有清楚空隙。','肘、腕和主轮廓没有合成一块。'),
    shot('侧面肖像线','half','standing','保持后肩略低，转身直到鼻梁和下颌线可辨。','看清面部侧线与肩形的关系。'),
    shot('稳坐斜膝','threeQuarter','sitting','确认座位稳固，膝盖偏向一侧，一手轻落在腿上。','肩、手、膝的前后顺序可见。'),
    shot('一道斜线','full','standing','斜站，肩、胯和脚依次向斜对角打开。','主轮廓和空间线条有一致方向。'),
    shot('收紧一侧空隙','half','standing','让一侧手臂靠近衣侧，另一侧留出较大空间。','大小空隙形成可比较的节奏。'),
    shot('低位曲线','full','squatting','在舒适范围浅蹲，留一侧手外展，避免压住衣物。','肘膝之间仍能读出空气。'),
    shot('袖口前伸','threeQuarter','leaning','在有支撑的平面旁停住，轻伸前臂露出袖口边沿。','袖口、手腕与背景分别清楚。'),
    shot('走动显料','full','walking','短距离向侧方走，观察衣物和身体轮廓分开的瞬间。','全身边缘无重要部分裁断。'),
    shot('衣纹宽窄对照','half','sitting','坐下后调整肘部与衣袖，让布料宽侧临近主光。','纹理在亮暗两边都能辨出。')
  ]
};

const teamSizes = new Map([
  ['leibovitz/lennon-ono', 2], ['leibovitz/vanity-fair', 3], ['leibovitz/obamas', 3],
  ['leibovitz/star-wars', 3], ['avedon/beatles-dylan', 3], ['lindbergh/vogue-1990', 4],
  ['goldin/ballad', 2], ['goldin/mirror', 2]
]);

export function buildCases(style, topic, masterId) {
  const key = topic ? masterId + '/' + topic.id : style.id;
  const variation = topic ? hashString(key) : 0;
  const direct = shots[style.sequence];
  const settingCount = topic ? 4 : 5;
  const shotCount = topic ? 5 : 10;
  const peopleCount = teamSizes.get(key) || 1;

  return Array.from({ length: settingCount }, (_, scene) => {
    const setting = style.settings[(scene + variation % style.settings.length) % style.settings.length];
    const cases = Array.from({ length: shotCount }, (_, index) => {
      const shot = direct[(index + variation % direct.length) % direct.length];
      const id = `${key}/case-${scene + 1}-${index + 1}`;
      return { id, title: setting.name + '·' + shot.title, setting, shot, peopleCount };
    });
    return { setting, cases };
  });
}
