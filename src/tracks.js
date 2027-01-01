// Track definitions. `points` are 2D control points (x, z) of a closed
// Catmull-Rom spline. The car starts at points[0] heading toward points[1].
//
// `elevation` is an optional list of [t, height] keypoints where t is the
// fraction of the lap (0..1) measured from the start line; heights are in
// metres and are interpolated smoothly around the lap. Tracks without an
// explicit profile get a gentle seeded one scaled by `elevationAmp`.
//
// `blocks`: rows of buildings line the road (city themes only).
//
// `kind` is 'real' for layouts inspired by real-world circuits, or 'original'.

export const TRACKS = [
  // ------------------------------------------------------------ Original
  {
    id: 'sunrise', name: 'Sunrise Speedway', theme: 'grass', difficulty: 1, kind: 'original',
    desc: 'A fast, flowing club circuit. Great for learning the ropes.',
    width: 16, elevationAmp: 5,
    points: [
      [0, 0], [130, 0], [230, 30], [290, 110], [280, 200], [200, 250],
      [90, 240], [-10, 275], [-140, 265], [-235, 195], [-255, 90],
      [-205, 10], [-100, -12],
    ],
  },
  {
    id: 'coastal', name: 'Azure Coast', theme: 'coastal', difficulty: 2, kind: 'original',
    desc: 'Cliff-side esses along the ocean. Watch the late apexes.',
    width: 15, elevationAmp: 12,
    points: [
      [0, 0], [150, 0], [265, -40], [345, 45], [335, 155], [245, 205],
      [205, 305], [100, 365], [-40, 335], [-90, 235], [-200, 225],
      [-295, 145], [-265, 30], [-165, -45], [-65, -22],
    ],
  },
  {
    id: 'harbor', name: 'Harbor Sprint', theme: 'coastal', difficulty: 2, kind: 'original',
    desc: 'A short, punchy dockside loop. Lap after lap of close racing.',
    width: 12, elevationAmp: 4,
    points: [
      [0, 0], [140, 0], [200, 60], [150, 140], [220, 220], [120, 290], [-20, 250],
      [-90, 160], [-200, 120], [-240, 30], [-150, -20], [-60, 10],
    ],
  },
  {
    id: 'desert', name: 'Mesa Verde Dash', theme: 'desert', difficulty: 3, kind: 'original',
    desc: 'Long straights, brutal hairpins, and a heat haze.',
    width: 18, elevationAmp: 8,
    points: [
      [0, 0], [200, 0], [400, 0], [485, 60], [475, 150], [385, 175],
      [300, 120], [200, 140], [150, 235], [200, 325], [350, 345],
      [425, 425], [350, 505], [150, 485], [-50, 465], [-205, 385],
      [-235, 260], [-150, 180], [-185, 80], [-100, 0],
    ],
  },
  {
    id: 'canyon', name: 'Canyon Run', theme: 'desert', difficulty: 2, kind: 'original',
    desc: 'Wide, sweeping bends carved through a red-rock canyon. Flat out.',
    width: 19, elevationAmp: 14,
    points: [
      [0, 0], [300, 0], [500, 80], [560, 220], [450, 320], [300, 300], [200, 400],
      [50, 480], [-150, 450], [-300, 360], [-350, 200], [-280, 80], [-150, 40],
    ],
  },
  {
    id: 'alpine', name: 'Alpine Ring', theme: 'alpine', difficulty: 3, kind: 'original',
    desc: 'Snow-lined mountain road with relentless direction changes.',
    width: 13, elevationAmp: 22,
    points: [
      [0, 0], [130, 0], [205, 60], [185, 155], [265, 215], [255, 315],
      [155, 345], [60, 285], [-40, 325], [-145, 295], [-165, 190],
      [-90, 130], [-125, 40], [-205, -30], [-125, -95], [-45, -60],
    ],
  },
  {
    id: 'pinecrest', name: 'Pinecrest Forest', theme: 'forest', difficulty: 2, kind: 'original',
    desc: 'A rolling woodland road with blind crests and a tight final complex.',
    width: 13, elevationAmp: 16,
    points: [
      [0, 0], [150, 0], [250, 70], [240, 180], [150, 240], [30, 200], [-50, 280],
      [-180, 300], [-260, 200], [-230, 90], [-130, 30],
    ],
  },
  {
    id: 'neon', name: 'Neon City Nights', theme: 'city', difficulty: 4, kind: 'original',
    desc: 'A night street circuit between towers. Tight, technical, unforgiving.',
    width: 12, blocks: true, elevationAmp: 3,
    points: [
      [0, 0], [180, 0], [300, 40], [325, 140], [245, 195], [125, 170],
      [60, 250], [130, 335], [265, 345], [335, 425], [245, 485],
      [80, 465], [-80, 475], [-180, 395], [-150, 280], [-225, 200],
      [-265, 90], [-185, 10], [-90, -20],
    ],
  },
  {
    id: 'downtown', name: 'Downtown Dash', theme: 'downtown', difficulty: 2, kind: 'original',
    desc: 'Round the blocks in the evening sun. Ten square corners between glass towers.',
    width: 13, blocks: true, elevationAmp: 3,
    points: [
      [0, 0], [45, 0], [110, 0], [174, 0], [239, 0], [260, 0], [280, 5], [295, 20], [300, 40], [300, 61],
      [300, 114], [300, 135], [305, 155], [320, 170], [340, 175], [361, 175], [414, 175], [435, 175], [455, 180], [470, 195],
      [475, 215], [475, 236], [475, 282], [475, 329], [475, 350], [470, 370], [455, 385], [435, 390], [414, 390], [356, 390],
      [299, 390], [241, 390], [220, 390], [200, 385], [185, 370], [180, 350], [180, 329], [180, 296], [180, 275], [175, 255],
      [160, 240], [140, 235], [119, 235], [82, 235], [46, 235], [25, 235], [5, 240], [-10, 255], [-15, 275], [-15, 296],
      [-15, 329], [-15, 350], [-20, 370], [-35, 385], [-55, 390], [-76, 390], [-112, 390], [-149, 390], [-170, 390], [-190, 385],
      [-205, 370], [-210, 350], [-210, 329], [-210, 262], [-210, 195], [-210, 128], [-210, 61], [-210, 40], [-205, 20], [-190, 5],
      [-170, 0], [-149, 0], [-84, 0],
    ],
  },
  {
    id: 'skyline', name: 'Skyline Loop', theme: 'city', difficulty: 3, kind: 'original',
    desc: 'The expressway round the towers at midnight: wide, rolling and very fast.',
    width: 18, blocks: true, elevationAmp: 12,
    points: [
      [0, 0], [210, 0], [420, -28], [590, -105], [745, -90], [815, 50], [760, 195], [620, 262], [480, 232], [352, 268],
      [300, 395], [180, 480], [10, 470], [-90, 372], [-205, 330], [-350, 372], [-485, 300], [-520, 150], [-425, 36], [-215, 2],
    ],
  },

  // ------------------------------------------------------------ Real-world inspired
  {
    id: 'silverstone', name: 'Silverstone', theme: 'grass', difficulty: 3, kind: 'real',
    desc: 'Inspired by the British GP circuit: Copse, Maggotts–Becketts, Hangar Straight, Stowe.',
    width: 16,
    elevation: [[0, 0], [0.15, 3], [0.3, -2], [0.45, 4], [0.6, 1], [0.75, -3], [0.9, 2]],
    points: [
      [0, 0], [130, -105], [250, -200], [310, -270], [380, -290], [440, -250], [445, -180], [500, -130], [570, -160], [575, -240],
      [480, -340], [340, -430], [200, -500], [90, -540], [50, -620], [120, -690], [220, -680], [340, -720], [450, -730], [540, -730],
      [610, -790], [670, -745], [730, -715], [810, -620], [900, -450], [890, -320], [810, -200], [640, -90], [420, 60], [200, 140],
      [-60, 170], [-130, 90],
    ],
  },
  {
    id: 'monza', name: 'Monza', theme: 'forest', difficulty: 2, kind: 'real',
    desc: 'Inspired by the Temple of Speed: long straights, three chicanes, the Lesmos and Parabolica.',
    width: 14,
    elevation: [[0, 0], [0.25, 1.5], [0.5, -1], [0.75, 1]],
    points: [
      [0, 0], [200, 0], [400, 0], [470, 22], [535, -35], [620, 40], [660, 170], [660, 280], [625, 335], [660, 390],
      [620, 440], [530, 490], [350, 560], [150, 620], [70, 650], [30, 610], [-40, 640], [-200, 520], [-320, 380],
      [-370, 230], [-330, 90], [-200, 20],
    ],
  },
  {
    id: 'spa', name: 'Spa-Francorchamps', theme: 'forest', difficulty: 4, kind: 'real',
    desc: 'Inspired by the Ardennes classic: La Source, the Eau Rouge climb, Kemmel, Pouhon, Blanchimont, Bus Stop.',
    width: 14,
    elevation: [[0, 0], [0.04, -2], [0.09, -22], [0.13, -4], [0.2, 12], [0.28, 16], [0.36, 8], [0.45, -4], [0.55, -18], [0.63, -30], [0.72, -22], [0.82, -10], [0.92, -2]],
    points: [
      [0, 0], [80, 0], [130, 20], [135, 80], [90, 120], [40, 200], [60, 270], [200, 300], [450, 330], [650, 350],
      [705, 405], [770, 365], [810, 440], [760, 520], [700, 530], [660, 600], [600, 720], [480, 790], [380, 760],
      [300, 800], [160, 830], [60, 760], [-120, 600], [-260, 450], [-340, 350], [-290, 285], [-335, 225],
      [-260, 120], [-140, 30],
    ],
  },
  {
    id: 'interlagos', name: 'Interlagos', theme: 'grass', difficulty: 3, kind: 'real',
    desc: 'Inspired by the São Paulo circuit: the Senna S plunge, Curva do Sol, Reta Oposta and the climb to the pits.',
    width: 15,
    elevation: [[0, 0], [0.08, -6], [0.16, -16], [0.3, -20], [0.42, -14], [0.52, -6], [0.62, -10], [0.72, -16], [0.8, -22], [0.9, -12]],
    points: [
      [0, 0], [180, 0], [280, -30], [300, -100], [245, -150], [230, -235], [295, -315], [420, -345], [620, -365], [780, -330],
      [805, -235], [740, -175], [660, -200], [600, -120], [650, -40], [600, 40], [520, 90], [470, 30], [400, 60], [300, 120],
      [150, 130], [-50, 120], [-150, 80], [-140, -10],
    ],
  },
  {
    id: 'redbull', name: 'Red Bull Ring', theme: 'alpine', difficulty: 2, kind: 'real',
    desc: 'Inspired by the Styrian hillside circuit: a steep climb to the hairpin, then a fast plunge home.',
    width: 14,
    elevation: [[0, 0], [0.12, 8], [0.28, 30], [0.38, 34], [0.5, 22], [0.62, 12], [0.75, 8], [0.88, 2]],
    points: [
      [0, 0], [220, 0], [320, 50], [380, 200], [430, 380], [410, 450], [340, 450], [250, 360], [160, 240], [80, 280],
      [-60, 330], [-200, 280], [-280, 180], [-300, 60], [-220, -20], [-100, -10],
    ],
  },
  {
    id: 'bahrain', name: 'Bahrain', theme: 'desert', difficulty: 3, kind: 'real',
    desc: 'Inspired by the Sakhir desert circuit: heavy braking into T1 and a twisting middle sector.',
    width: 16,
    elevation: [[0, 0], [0.2, 3], [0.35, -2], [0.5, 4], [0.65, 6], [0.8, 2]],
    points: [
      [0, 0], [250, 0], [430, 0], [480, 40], [450, 100], [500, 150], [560, 230], [520, 320], [430, 380], [320, 420],
      [220, 500], [100, 560], [40, 500], [80, 400], [20, 320], [-100, 300], [-220, 360], [-320, 300], [-300, 180],
      [-360, 80], [-260, 10], [-120, 0],
    ],
  },
  {
    id: 'cota', name: 'Circuit of the Americas', theme: 'grass', difficulty: 4, kind: 'real',
    desc: 'Inspired by Austin: the steep climb to Turn 1, the esses, the long back straight and the stadium section.',
    width: 15,
    elevation: [[0, 0], [0.06, 14], [0.1, 12], [0.2, 4], [0.32, 0], [0.45, -2], [0.55, 2], [0.68, 6], [0.8, 2], [0.9, -2]],
    points: [
      [0, 0], [200, 0], [300, -60], [260, -140], [170, -180], [190, -260], [100, -320], [130, -400], [40, -470], [90, -560],
      [220, -620], [420, -650], [600, -640], [640, -560], [560, -500], [560, -380], [640, -330], [600, -240], [520, -220],
      [560, -120], [480, -40], [340, 60], [180, 100], [20, 125], [-140, 85], [-155, -20],
    ],
  },
  {
    id: 'zandvoort', name: 'Zandvoort', theme: 'coastal', difficulty: 3, kind: 'real',
    desc: 'Inspired by the Dutch dunes circuit: Tarzan, the flowing dune section and the banked final corner.',
    width: 13,
    elevation: [[0, 0], [0.12, -4], [0.25, 6], [0.4, 2], [0.55, 9], [0.7, 4], [0.85, -3]],
    points: [
      [0, 0], [200, 0], [300, 40], [280, 120], [200, 160], [140, 240], [180, 330], [120, 400], [20, 380], [-40, 300],
      [-140, 330], [-200, 430], [-300, 450], [-360, 360], [-300, 250], [-360, 150], [-300, 50], [-160, 0],
    ],
  },

  // ------------------------------------------------------------ Point-to-point stages
  {
    id: 'summit', name: 'Summit Hillclimb', theme: 'alpine', difficulty: 4, kind: 'stage', open: true, lengthKm: 6.5,
    desc: 'A relentless mountain climb: 390 m of ascent through switchbacks to the snow line.',
    width: 12,
    elevation: [[0, 0], [0.1, 30], [0.2, 70], [0.3, 120], [0.4, 150], [0.5, 200], [0.6, 240], [0.7, 300], [0.8, 330], [0.9, 370], [1, 390]],
    points: [
      [-160, 0], [-80, 0], [0, 0], [98, 114], [196, 91], [322, 63], [369, -96], [475, -185], [564, -171], [658, -139],
      [712, -46], [812, -24], [913, 111], [1075, 113], [1198, 31], [1208, -132], [1333, -243], [1438, -375], [1506, -468], [1544, -571],
      [1559, -698], [1655, -730], [1783, -779], [1788, -899], [1919, -949], [1998, -1047], [2158, -1022], [2315, -1042], [2435, -1025], [2470, -1125],
      [2423, -1248], [2493, -1253], [2551, -1118], [2635, -991], [2713, -869], [2818, -774], [2900, -780], [3042, -822], [3161, -755], [3254, -631],
      [3395, -674], [3462, -795], [3467, -910], [3424, -981], [3340, -1048], [3229, -1063], [3108, -1044], [3036, -1164], [3054, -1303], [3069, -1422],
      [3082, -1521],
    ],
  },
  {
    id: 'coastroad', name: 'Coast Road Run', theme: 'coastal', difficulty: 2, kind: 'stage', open: true, lengthKm: 9.8,
    desc: 'Nearly ten kilometres of fast, flowing coastal highway. Keep it pinned.',
    width: 14,
    elevation: [[0, 0], [0.1, 12], [0.2, -6], [0.35, 18], [0.5, 4], [0.65, 22], [0.8, -4], [0.9, 10], [1, 0]],
    points: [
      [-160, 0], [-80, 0], [0, 0], [198, -137], [368, -281], [419, -529], [659, -661], [787, -831], [869, -1094], [1004, -1189],
      [1268, -1314], [1508, -1278], [1692, -1323], [1945, -1228], [2057, -1096], [2299, -1040], [2509, -1141], [2658, -1255], [2771, -1470], [3005, -1562],
      [3233, -1564], [3474, -1474], [3633, -1523], [3793, -1652], [4043, -1818], [4188, -1879], [4484, -1903], [4621, -1964], [4868, -2016], [5043, -2024],
      [5242, -1865], [5312, -1715], [5434, -1641], [5666, -1616], [5882, -1681], [6110, -1741], [6288, -1903], [6424, -1985], [6616, -2169], [6738, -2345],
      [6768, -2502], [6853, -2743], [6920, -2974], [7066, -3035], [7335, -3021], [7455, -3014], [7555, -3009],
    ],
  },
  {
    id: 'dunes', name: 'Dune Crossing', theme: 'desert', difficulty: 3, kind: 'stage', open: true, lengthKm: 9.3,
    desc: 'A high-speed desert dash over rolling dunes with blind crests.',
    width: 16,
    elevation: [[0, 0], [0.08, 20], [0.16, -5], [0.25, 28], [0.35, 10], [0.45, 35], [0.55, 15], [0.65, 40], [0.78, 8], [0.9, 25], [1, 12]],
    points: [
      [-160, 0], [-80, 0], [0, 0], [244, 125], [539, 120], [652, 270], [707, 560], [626, 821], [654, 1025], [670, 1277],
      [816, 1404], [924, 1671], [995, 1910], [1055, 2188], [1196, 2252], [1407, 2474], [1515, 2768], [1470, 2920], [1372, 3105], [1255, 3283],
      [1148, 3552], [1029, 3726], [1014, 3964], [1144, 4091], [1414, 4096], [1574, 4128], [1813, 4239], [2015, 4165], [2224, 4198], [2315, 4349],
      [2542, 4447], [2783, 4564], [2818, 4717], [3004, 4915], [3180, 4929], [3409, 5016], [3555, 5078], [3626, 5211], [3824, 5287], [4076, 5306],
      [4309, 5472], [4407, 5542], [4488, 5600],
    ],
  },
  {
    id: 'forestrally', name: 'Pinewood Rally Stage', theme: 'forest', difficulty: 4, kind: 'stage', open: true, lengthKm: 6.0,
    desc: 'Narrow, twisty forest road with hairpins and rolling crests. Rally-car territory.',
    width: 11,
    elevation: [[0, 0], [0.1, -15], [0.2, 10], [0.3, -20], [0.42, 25], [0.55, 0], [0.65, 30], [0.75, 5], [0.85, -15], [1, -5]],
    points: [
      [-160, 0], [-80, 0], [0, 0], [57, 110], [183, 95], [305, 64], [412, -31], [472, -147], [588, -119], [561, -38],
      [611, 46], [693, 25], [807, 71], [904, -27], [878, -145], [846, -221], [808, -313], [814, -456], [824, -561], [875, -616],
      [991, -687], [1076, -759], [1180, -677], [1290, -642], [1339, -581], [1341, -495], [1278, -456], [1149, -392], [1143, -320], [1265, -287],
      [1383, -288], [1446, -327], [1526, -443], [1522, -522], [1604, -610], [1628, -737], [1661, -813], [1730, -913], [1775, -1000], [1734, -1143],
      [1871, -1198], [2010, -1185], [2082, -1062], [2124, -974], [2200, -894], [2218, -810], [2234, -670], [2313, -629], [2378, -529], [2440, -473],
      [2514, -497], [2549, -559], [2643, -540], [2760, -516], [2858, -496],
    ],
  },
  {
    id: 'midnight', name: 'Midnight Run', theme: 'city', difficulty: 3, kind: 'stage', open: true, lengthKm: 6.5,
    desc: 'Right across Turbo City after dark: square corners, long avenues and no second lap.',
    width: 13, blocks: true,
    elevation: [[0, 0], [0.12, 4], [0.25, -3], [0.4, 8], [0.55, 2], [0.7, 10], [0.85, 1], [1, 5]],
    points: [
      [-160, 0], [-80, 0], [0, 0], [100, 0], [165, 0], [230, 0], [295, 0], [360, 0], [425, 0], [490, 0],
      [514, 0], [537, 6], [554, 23], [560, 46], [560, 70], [560, 125], [560, 180], [560, 204], [566, 227], [583, 244],
      [606, 250], [630, 250], [693, 250], [757, 250], [820, 250], [844, 250], [867, 244], [884, 227], [890, 204], [890, 180],
      [890, 117], [890, 53], [890, -10], [890, -34], [896, -57], [913, -74], [936, -80], [960, -80], [1021, -80], [1081, -80],
      [1141, -80], [1202, -80], [1262, -80], [1323, -80], [1341, -80], [1359, -76], [1373, -67], [1386, -54], [1427, -13], [1467, 27],
      [1507, 67], [1548, 108], [1588, 148], [1601, 161], [1616, 171], [1634, 175], [1652, 175], [1703, 175], [1754, 175], [1804, 175],
      [1829, 175], [1852, 181], [1868, 198], [1875, 221], [1875, 245], [1875, 295], [1875, 344], [1875, 369], [1881, 392], [1898, 408],
      [1921, 415], [1945, 415], [2015, 415], [2085, 415], [2155, 415], [2224, 415], [2249, 415], [2272, 408], [2288, 392], [2295, 369],
      [2295, 344], [2295, 277], [2295, 210], [2295, 142], [2295, 75], [2295, 51], [2301, 28], [2318, 11], [2341, 5], [2365, 5],
      [2428, 5], [2491, 5], [2554, 5], [2617, 5], [2636, 5], [2653, 1], [2668, -9], [2681, -22], [2730, -71], [2779, -119],
      [2827, -168], [2876, -217], [2925, -266], [2938, -279], [2953, -289], [2971, -292], [2989, -292], [3053, -292], [3117, -292], [3181, -292],
      [3206, -292], [3229, -286], [3245, -269], [3252, -246], [3252, -222], [3252, -156], [3252, -89], [3252, -23], [3252, 2], [3258, 25],
      [3275, 41], [3298, 48], [3322, 48], [3390, 48], [3459, 48], [3528, 48], [3597, 48], [3666, 48], [3734, 48], [3752, 48],
      [3770, 51], [3785, 61], [3798, 74], [3838, 114], [3878, 154], [3918, 194], [3957, 233], [3970, 246], [3980, 261], [3984, 279],
      [3984, 297], [3984, 348], [3984, 399], [3984, 450], [3984, 474], [3990, 497], [4007, 514], [4030, 520], [4054, 520], [4124, 520],
      [4194, 520], [4264, 520], [4334, 520], [4404, 520],
    ],
  },
];

// Colours and light of each kind of place. sky / ground: light from above and thrown back from below;
// fog: the haze, and the sky at the horizon; skyTop, skyGlow, clouds (0..1 cover), cloudShade: the painted sky;
// sunElev: height of the sun in degrees; sun, ambient, env: strength of the sun, the ground's glow and the sky's light.
export const THEMES = {
  grass:   { sky: 0x9cc3e6, fog: 0xb4cfe2, skyTop: 0x1d5fb4, skyGlow: 0xffe6bd, skyGlowAmt: 0.42, sunElev: 31, clouds: 0.62, cloudShade: 0x8d9db4, sunLight: 0xffe3bd, backdrop: 'meadow', biome: 'meadow', ground: 0x6a913e, groundAlt: 0x588034, sun: 1.12, ambient: 0.34, env: 0.62, night: false, water: null, buildings: false, road: 0x5a5a5d, hills: 10 },
  coastal: { sky: 0x9fd0ee, fog: 0xb9dcea, skyTop: 0x1767c0, skyGlow: 0xffeccb, skyGlowAmt: 0.4, sunElev: 27, clouds: 0.5, cloudShade: 0x93a6bb, sunLight: 0xffe2b6, backdrop: 'coast', biome: 'coast', ground: 0x7c9d4a, groundAlt: 0x6c8c40, sun: 1.2, ambient: 0.34, env: 0.64, night: false, water: 0x0d4a63, buildings: false, road: 0x5e5d5e, hills: 12 },
  desert:  { sky: 0xd9c4a4, fog: 0xe6cfa8, skyTop: 0x2b6fb0, skyGlow: 0xffdca0, skyGlowAmt: 0.6, sunElev: 23, sunSize: 1.4, sunColor: 0xffe2a8, clouds: 0.3, cloudShade: 0xb89f8a, sunLight: 0xffd39c, backdrop: 'desert', biome: 'desert', ground: 0xc79a62, groundAlt: 0xb98a54, sun: 1.25, ambient: 0.3, env: 0.56, night: false, water: null, buildings: false, road: 0x655c54, hills: 14 },
  forest:  { sky: 0x9fbfd8, fog: 0xb3c8d4, skyTop: 0x2a66ab, skyGlow: 0xffe9c4, skyGlowAmt: 0.4, sunElev: 33, clouds: 0.72, cloudShade: 0x8794a6, sunLight: 0xffe0b4, backdrop: 'forest', biome: 'forest', ground: 0x577c39, groundAlt: 0x4a6e31, sun: 1.12, ambient: 0.32, env: 0.6, night: false, water: null, buildings: false, road: 0x565658, hills: 16 },
  alpine:  { sky: 0xbcd6ee, fog: 0xc6dbec, skyTop: 0x1a55a6, skyGlow: 0xfff0d6, skyGlowAmt: 0.35, sunElev: 27, clouds: 0.45, cloudShade: 0x93a7c0, sunLight: 0xffe6c6, backdrop: 'alpine', biome: 'alpine', ground: 0xdfe6ee, groundAlt: 0xd2dde8, sun: 0.98, ambient: 0.24, env: 0.5, night: false, water: null, buildings: false, road: 0x54575c, hills: 24 },
  city:    { sky: 0x2a1f6e, fog: 0x2a1a4e, skyTop: 0x070820, skyGlow: 0xe04a9c, skyGlowAmt: 0.7, moon: true, sunElev: 26, sunSize: 0.9, sunColor: 0xd6deff, clouds: 0.34, cloudColor: 0x553067, cloudShade: 0x1d133c, backdrop: 'city', biome: null, ground: 0x3a3a44, groundAlt: 0x31313a, sun: 0.3, ambient: 0.5, env: 1.1, night: true, water: null, buildings: true, road: 0x45454c, hills: 2 },
  // the city in the evening sun: the same towers with daylight on them
  downtown:{ sky: 0xe2b893, fog: 0xe6c3a0, skyTop: 0x2c5a9e, skyGlow: 0xffc27a, skyGlowAmt: 0.75, sunElev: 17, sunSize: 1.5, sunColor: 0xffd694, clouds: 0.5, cloudColor: 0xffe6cc, cloudShade: 0xa98a94, sunLight: 0xffc48a, backdrop: 'city', biome: null, ground: 0x8b8a86, groundAlt: 0x7c7b79, sun: 1.2, ambient: 0.34, env: 0.62, night: false, water: null, buildings: true, road: 0x57575a, hills: 2 },
};

export function getTrack(id) { return TRACKS.find(t => t.id === id) || TRACKS[0]; }
