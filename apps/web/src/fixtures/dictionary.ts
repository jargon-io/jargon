import type { Character, EntryForm, EntrySense, FrequencyRank, SentenceDetail, SentencePicture } from "@jargon/db";
import { trimmed } from "./trimmed.ts";

// GET https://jargon.io/api/sentence/tatoeba/5342. Fields used by the component stories.
export const sentence = trimmed<SentenceDetail>({
  "sourceId": "tatoeba",
  "ref": "5342",
  "language": "ja",
  "text": "映画は2時間続いた。",
  "author": "mookeee",
  "license": "CC-BY-2.0-FR",
  "speech": [
    {
      "url": "https://media.jargon.io/67c132ad20ac286c292345523e356d92.mp3",
      "mime": "audio/mpeg",
      "durationMs": 2220,
      "peaks": [
        40,
        63,
        46,
        42,
        50,
        46,
        53,
        46,
        32,
        17,
        5,
        3,
        28,
        40,
        49,
        39,
        41,
        54,
        56,
        47,
        23,
        28,
        19,
        31,
        27,
        28,
        38,
        7,
        6,
        2,
        0,
        1
      ],
      "machine": "ElevenLabs Eleven v4, Ryu",
      "voice": "Ryu"
    }
  ],
  "tokens": [
    {
      "text": "映画",
      "reading": "えいが",
      "pos": "名詞-普通名詞-一般"
    },
    {
      "text": "は",
      "pos": "助詞-係助詞"
    },
    {
      "text": "2",
      "pos": "名詞-数詞"
    },
    {
      "text": "時間",
      "reading": "じかん",
      "pos": "名詞-普通名詞-助数詞可能"
    },
    {
      "text": "続い",
      "reading": "つづい",
      "pos": "動詞-非自立可能",
      "inflection": {
        "word": "続く",
        "before": "た"
      }
    },
    {
      "text": "た",
      "pos": "助動詞"
    },
    {
      "text": "。",
      "pos": "補助記号-句点"
    }
  ],
  "translations": [
    {
      "language": "en",
      "text": "The film lasted 2 hours."
    }
  ],
  "rating": 1558,
  "level": 1,
  "words": [
    {
      "sourceId": "jmdict",
      "ref": "1173720",
      "headword": "映画",
      "reading": "えいが",
      "gloss": "movie",
      "pos": [
        "n"
      ],
      "rating": 1236,
      "positions": [
        0
      ],
      "runs": [
        {
          "position": 0,
          "length": 1
        }
      ]
    },
    {
      "sourceId": "jmdict",
      "ref": "2028920",
      "headword": "は",
      "gloss": "indicates sentence topic",
      "pos": [
        "prt"
      ],
      "rating": 612,
      "positions": [
        1
      ],
      "runs": [
        {
          "position": 1,
          "length": 1
        }
      ]
    },
    {
      "sourceId": "jmdict",
      "ref": "1315920",
      "headword": "時間",
      "reading": "じかん",
      "gloss": "hour",
      "pos": [
        "n"
      ],
      "rating": 1065,
      "positions": [
        3
      ],
      "runs": [
        {
          "position": 3,
          "length": 1
        }
      ]
    },
    {
      "sourceId": "jmdict",
      "ref": "1405790",
      "headword": "続く",
      "reading": "つづく",
      "gloss": "to continue",
      "pos": [
        "v5k",
        "vi"
      ],
      "rating": 1422,
      "positions": [
        4
      ],
      "runs": [
        {
          "position": 4,
          "length": 1
        }
      ]
    },
    {
      "sourceId": "jmdict",
      "ref": "2654250",
      "headword": "た",
      "gloss": "did",
      "pos": [
        "aux-v"
      ],
      "rating": 597,
      "positions": [
        5
      ],
      "runs": [
        {
          "position": 5,
          "length": 1
        }
      ]
    }
  ],
  "grammar": [
    {
      "slug": "は",
      "pattern": "は",
      "summary": "Marks the topic of the sentence, what the rest of the sentence is about, often with a sense of contrast.",
      "rating": 1050,
      "positions": [
        1
      ]
    },
    {
      "slug": "past",
      "pattern": "past",
      "summary": "The plain past tense marks an action or state as finished or in the past, ending in た or だ.",
      "rating": 1050,
      "positions": [
        4,
        5
      ]
    }
  ],
  "characters": [
    {
      "text": "映",
      "meaning": "reflect",
      "readings": [
        "エイ",
        "うつ.る",
        "うつ.す",
        "は.える",
        "-ば.え"
      ],
      "rating": 1618.2727290421496
    },
    {
      "text": "画",
      "meaning": "brush-stroke",
      "readings": [
        "ガ",
        "カク",
        "エ",
        "カイ",
        "えが.く",
        "かく.する",
        "かぎ.る",
        "はかりごと",
        "はか.る"
      ],
      "rating": 1228.690448096198
    },
    {
      "text": "時",
      "meaning": "time",
      "readings": [
        "ジ",
        "とき",
        "-どき"
      ],
      "rating": 731.5928772409917
    },
    {
      "text": "間",
      "meaning": "interval",
      "readings": [
        "カン",
        "ケン",
        "あいだ",
        "ま",
        "あい"
      ],
      "rating": 883.6012049979613
    },
    {
      "text": "続",
      "meaning": "continue",
      "readings": [],
      "rating": 1592.295535339199
    }
  ],
  "difficulty": {
    "level": 1,
    "rank": 12043,
    "total": 698497,
    "distribution": {
      "density": [
        0.00306,
        0.00979,
        0.0154,
        0.0208,
        0.0256,
        0.0293,
        0.0324,
        0.0354,
        0.0381,
        0.0404,
        0.0426,
        0.0445,
        0.0462,
        0.0474,
        0.0486,
        0.0497,
        0.0509,
        0.052,
        0.0526,
        0.0535,
        0.0536,
        0.0541,
        0.0541,
        0.0541,
        0.054,
        0.0546,
        0.0547,
        0.0546,
        0.0554,
        0.0554,
        0.0554,
        0.0556,
        0.0557,
        0.0564,
        0.057,
        0.0572,
        0.0574,
        0.0576,
        0.0573,
        0.0572,
        0.0573,
        0.0577,
        0.0581,
        0.0583,
        0.0587,
        0.0592,
        0.0596,
        0.0598,
        0.0599,
        0.0602,
        0.0607,
        0.0612,
        0.0614,
        0.0623,
        0.0626,
        0.0634,
        0.064,
        0.0643,
        0.0652,
        0.0654,
        0.0661,
        0.0662,
        0.0669,
        0.0672,
        0.0675,
        0.0678,
        0.0679,
        0.0681,
        0.0678,
        0.0679,
        0.0677,
        0.07,
        0.0749,
        0.0799,
        0.0829,
        0.0849,
        0.0861,
        0.0873,
        0.0883,
        0.0881,
        0.0841,
        0.08,
        0.0764,
        0.0732,
        0.0707,
        0.0681,
        0.066,
        0.0633,
        0.0607,
        0.0582,
        0.0553,
        0.0528,
        0.0497,
        0.0465,
        0.0425,
        0.038,
        0.0323,
        0.0253,
        0.0174,
        0.00729
      ],
      "levels": [
        0.1404,
        0.3216,
        0.519,
        0.7425
      ]
    }
  },
  "list": {
    "items": [
      {
        "kind": "sentence",
        "sentence": {
          "sourceId": "tatoeba",
          "ref": "866717",
          "language": "ja",
          "text": "そのコンサートは3時間続いた。",
          "author": "thyc244",
          "license": "CC-BY-2.0-FR",
          "tokens": [
            {
              "text": "その",
              "pos": "連体詞"
            },
            {
              "text": "コンサート",
              "pos": "名詞-普通名詞-一般"
            },
            {
              "text": "は",
              "marked": true
            },
            {
              "text": "3",
              "pos": "名詞-数詞"
            },
            {
              "text": "時間",
              "reading": "じかん",
              "pos": "名詞-普通名詞-助数詞可能"
            },
            {
              "text": "続い",
              "reading": "つづい",
              "marked": true
            },
            {
              "text": "た",
              "marked": true
            },
            {
              "text": "。",
              "pos": "補助記号-句点"
            }
          ],
          "translations": [
            {
              "language": "en",
              "text": "The concert lasted about three hours."
            }
          ],
          "rating": 1668,
          "level": 1,
          "words": [
            {
              "pos": [
                "adj-pn"
              ],
              "rating": 975,
              "runs": [
                {
                  "position": 0,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "n"
              ],
              "rating": 1527,
              "runs": [
                {
                  "position": 1,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "prt"
              ],
              "runs": [
                {
                  "position": 2,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "n"
              ],
              "rating": 1065,
              "runs": [
                {
                  "position": 4,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "v5k",
                "vi"
              ],
              "rating": 1422,
              "runs": [
                {
                  "position": 5,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "aux-v"
              ],
              "runs": [
                {
                  "position": 6,
                  "length": 1
                }
              ]
            }
          ],
          "grammar": [
            {
              "positions": [
                2
              ]
            },
            {
              "positions": [
                5,
                6
              ]
            }
          ]
        },
        "rating": 1668
      },
      {
        "kind": "word",
        "word": {
          "sourceId": "jmdict",
          "ref": "2542450",
          "language": "ja",
          "headword": "続いて",
          "reading": "つづいて",
          "gloss": "after ...",
          "parts": {
            "tokens": [
              {
                "text": "続い",
                "reading": "つづい",
                "pos": "動詞-非自立可能"
              },
              {
                "text": "て",
                "pos": "助詞-接続助詞"
              }
            ],
            "words": [
              {
                "pos": [
                  "v5k",
                  "vi"
                ],
                "rating": 1422,
                "runs": [
                  {
                    "position": 0,
                    "length": 1
                  }
                ]
              },
              {
                "pos": [
                  "prt"
                ],
                "runs": [
                  {
                    "position": 1,
                    "length": 1
                  }
                ]
              }
            ],
            "grammar": []
          }
        },
        "rating": 1416
      },
      {
        "kind": "sentence",
        "sentence": {
          "sourceId": "tatoeba",
          "ref": "5341",
          "language": "ja",
          "text": "映画は2時に始まった。",
          "author": "bunbuku",
          "license": "CC-BY-2.0-FR",
          "tokens": [
            {
              "text": "映画",
              "reading": "えいが",
              "pos": "名詞-普通名詞-一般"
            },
            {
              "text": "は",
              "marked": true
            },
            {
              "text": "2",
              "pos": "名詞-数詞"
            },
            {
              "text": "時",
              "reading": "じ",
              "pos": "名詞-普通名詞-助数詞可能"
            },
            {
              "text": "に"
            },
            {
              "text": "始まっ",
              "reading": "はじまっ",
              "marked": true
            },
            {
              "text": "た",
              "marked": true
            },
            {
              "text": "。",
              "pos": "補助記号-句点"
            }
          ],
          "translations": [
            {
              "language": "en",
              "text": "The film began at 2."
            }
          ],
          "rating": 1596,
          "level": 1,
          "words": [
            {
              "pos": [
                "n"
              ],
              "rating": 1236,
              "runs": [
                {
                  "position": 0,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "prt"
              ],
              "runs": [
                {
                  "position": 1,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "suf"
              ],
              "rating": 1197,
              "runs": [
                {
                  "position": 3,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "prt"
              ],
              "runs": [
                {
                  "position": 4,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "v5r",
                "vi"
              ],
              "rating": 1440,
              "runs": [
                {
                  "position": 5,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "aux-v"
              ],
              "runs": [
                {
                  "position": 6,
                  "length": 1
                }
              ]
            }
          ],
          "grammar": [
            {
              "positions": [
                1
              ]
            },
            {
              "positions": [
                4
              ]
            },
            {
              "positions": [
                5,
                6
              ]
            }
          ]
        },
        "rating": 1596
      },
      {
        "kind": "word",
        "word": {
          "sourceId": "jmdict",
          "ref": "1162940",
          "language": "ja",
          "headword": "一時間",
          "reading": "いちじかん",
          "gloss": "one hour",
          "parts": {
            "tokens": [
              {
                "text": "一",
                "reading": "いち",
                "pos": "名詞-数詞"
              },
              {
                "text": "時間",
                "reading": "じかん",
                "pos": "名詞-普通名詞-助数詞可能"
              }
            ],
            "words": [
              {
                "pos": [
                  "num",
                  "pref"
                ],
                "rating": 897,
                "runs": [
                  {
                    "position": 0,
                    "length": 1
                  }
                ]
              },
              {
                "pos": [
                  "n"
                ],
                "rating": 1065,
                "runs": [
                  {
                    "position": 1,
                    "length": 1
                  }
                ]
              }
            ],
            "grammar": []
          }
        },
        "rating": 1538
      },
      {
        "kind": "sentence",
        "sentence": {
          "sourceId": "tatoeba",
          "ref": "166689",
          "language": "ja",
          "text": "私たちは２時間歩いた。",
          "author": "bunbuku",
          "license": "CC-BY-2.0-FR",
          "tokens": [
            {
              "text": "私",
              "reading": "わたし",
              "pos": "代名詞"
            },
            {
              "text": "たち",
              "pos": "接尾辞-名詞的-一般"
            },
            {
              "text": "は",
              "marked": true
            },
            {
              "text": "２",
              "pos": "名詞-数詞"
            },
            {
              "text": "時間",
              "reading": "じかん",
              "pos": "名詞-普通名詞-助数詞可能"
            },
            {
              "text": "歩い",
              "reading": "あるい",
              "marked": true
            },
            {
              "text": "た",
              "marked": true
            },
            {
              "text": "。",
              "pos": "補助記号-句点"
            }
          ],
          "translations": [
            {
              "language": "en",
              "text": "We walked for two hours."
            }
          ],
          "rating": 1628,
          "level": 1,
          "words": [
            {
              "pos": [
                "pn"
              ],
              "rating": 1141,
              "runs": [
                {
                  "position": 0,
                  "length": 2
                }
              ]
            },
            {
              "runs": [
                {
                  "position": 0,
                  "length": 1
                }
              ]
            },
            {
              "runs": [
                {
                  "position": 1,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "prt"
              ],
              "runs": [
                {
                  "position": 2,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "n"
              ],
              "rating": 1065,
              "runs": [
                {
                  "position": 4,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "v5k",
                "vi"
              ],
              "rating": 1530,
              "runs": [
                {
                  "position": 5,
                  "length": 1
                }
              ]
            },
            {
              "pos": [
                "aux-v"
              ],
              "runs": [
                {
                  "position": 6,
                  "length": 1
                }
              ]
            }
          ],
          "grammar": [
            {
              "positions": [
                2
              ]
            },
            {
              "positions": [
                5,
                6
              ]
            }
          ]
        },
        "rating": 1628
      },
      {
        "kind": "word",
        "word": {
          "sourceId": "jmdict",
          "ref": "1173740",
          "language": "ja",
          "headword": "映画監督",
          "reading": "えいがかんとく",
          "gloss": "movie director",
          "parts": {
            "tokens": [
              {
                "text": "映画",
                "reading": "えいが",
                "pos": "名詞-普通名詞-一般"
              },
              {
                "text": "監督",
                "reading": "かんとく",
                "pos": "名詞-普通名詞-サ変可能"
              }
            ],
            "words": [
              {
                "pos": [
                  "n"
                ],
                "rating": 1236,
                "runs": [
                  {
                    "position": 0,
                    "length": 1
                  }
                ]
              },
              {
                "pos": [
                  "n"
                ],
                "rating": 1374,
                "runs": [
                  {
                    "position": 1,
                    "length": 1
                  }
                ]
              }
            ],
            "grammar": []
          }
        },
        "rating": 1587
      }
    ],
    "page": {
      "page": 1,
      "size": 16,
      "total": 93
    },
    "filter": {},
    "facets": {
      "kind": {
        "all": 93,
        "values": [
          {
            "value": "grammar",
            "count": 2
          },
          {
            "value": "word",
            "count": 43
          },
          {
            "value": "character",
            "count": 5
          },
          {
            "value": "sentence",
            "count": 43
          }
        ]
      },
      "level": {
        "values": [
          {
            "value": 1,
            "count": 43
          },
          {
            "value": 2,
            "count": 20
          },
          {
            "value": 3,
            "count": 23
          },
          {
            "value": 4,
            "count": 3
          },
          {
            "value": 5,
            "count": 4
          }
        ]
      },
      "reading": {
        "all": 93,
        "values": []
      }
    }
  },
  "sources": [],
  "translationTotal": 1
});

// GET https://jargon.io/api/character/準. Fields used by the component stories.
export const character = trimmed<Character>({
  "text": "準",
  "strokes": {
    "sourceId": "kanjivg",
    "group": {
      "element": "準",
      "strokes": [],
      "parts": [
        {
          "position": "top",
          "strokes": [],
          "parts": [
            {
              "element": "氵",
              "strokes": [
                "M29.11,12.25c3.12,1.36,8.04,5.61,8.83,7.73",
                "M21.88,27.12c3.27,1.26,8.44,5.2,9.26,7.17",
                "M22.51,58.14c1.5,0.73,3.3,0.77,4.25-0.14c2.75-2.64,5.5-5.88,7.99-9.25"
              ],
              "parts": []
            },
            {
              "element": "隼",
              "part": 1,
              "strokes": [],
              "parts": [
                {
                  "element": "隹",
                  "strokes": [
                    "M74.9,9.5c0.05,0.57-0.02,1.32-0.19,1.81c-1.14,3.12-2.59,5.52-5.21,9.32",
                    "M51.83,23.31c5.73-0.72,24.54-2.55,33-3.47c1.95-0.21,3.35-0.38,3.92-0.47",
                    "M69.26,23.3c0.33,0.29,0.59,1.68,0.59,2.17c0,5.02-0.16,19.15-0.16,28.14",
                    "M53.04,34.33c5.14-0.48,21.94-2.02,29.71-2.78c1.96-0.19,3.38-0.34,3.93-0.4",
                    "M52.26,45.52c5.57-0.42,23.31-2.35,31.98-3.06c1.91-0.16,3.44-0.25,4.36-0.26",
                    "M52.46,56.79c5.52-0.59,24.97-3.55,35.04-3.42c2.37,0.03,4.24,0.15,5.29,0.4"
                  ],
                  "parts": [
                    {
                      "element": "亻",
                      "strokes": [
                        "M55.36,8.75c0.16,1.17-0.04,2.7-0.56,3.7C51.53,18.83,47.38,24.23,39.88,32",
                        "M50.38,22.98c0.82,0.82,1.42,2.11,1.46,3.51c0.19,6.7,0.21,18.01,0.21,26.76c0,1.81,0,3.21,0.06,4"
                      ],
                      "parts": []
                    }
                  ]
                }
              ]
            }
          ]
        },
        {
          "element": "隼",
          "position": "bottom",
          "part": 2,
          "strokes": [],
          "parts": [
            {
              "element": "十",
              "strokes": [
                "M13.13,77.73c3.26,1.16,7.04,1,10.37,0.63c19.38-2.11,49.21-4.21,63.63-4.73c2.95-0.11,5.85-0.19,8.75,0.44",
                "M52.66,62.63c0.92,0.92,1.82,2.74,1.82,4.53c0,0.92,0.06,14.59,0.06,27.59c0,2.18-0.01,4.64-0.04,5.88"
              ],
              "parts": []
            }
          ]
        }
      ]
    },
    "parts": [
      {
        "text": "隼",
        "meaning": "falcon"
      }
    ]
  },
  "readings": [
    {
      "language": "ja",
      "type": "on",
      "system": "kana",
      "text": "ジュン",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "type": "kun",
      "system": "kana",
      "text": "じゅん.じる",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "type": "kun",
      "system": "kana",
      "text": "じゅん.ずる",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "type": "kun",
      "system": "kana",
      "text": "なぞら.える",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "type": "kun",
      "system": "kana",
      "text": "のり",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "type": "kun",
      "system": "kana",
      "text": "ひと.しい",
      "sourceId": "kanjidic2"
    }
  ],
  "meanings": [
    {
      "language": "ja",
      "glossLanguage": "en",
      "text": "semi-",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "glossLanguage": "en",
      "text": "correspond to",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "glossLanguage": "en",
      "text": "proportionate to",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "glossLanguage": "en",
      "text": "conform",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "glossLanguage": "en",
      "text": "imitate",
      "sourceId": "kanjidic2"
    }
  ],
  "facts": [
    {
      "language": "ja",
      "scheme": "strokes",
      "value": "13",
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "scheme": "grade",
      "value": "5",
      "rank": 5,
      "sourceId": "kanjidic2"
    },
    {
      "language": "ja",
      "scheme": "jlpt-pre2010",
      "value": "2",
      "rank": 3,
      "sourceId": "kanjidic2"
    }
  ],
  "sources": [
    {
      "id": "kanjidic2",
      "name": "KANJIDIC2",
      "version": "2026-11-30",
      "url": "https://www.edrdg.org/wiki/index.php/KANJIDIC_Project",
      "license": "CC-BY-SA-4.0",
      "licenseUrl": "https://www.edrdg.org/edrdg/licence.html",
      "attribution": "This dataset uses the KANJIDIC2 dictionary file. This file is the property of the Electronic Dictionary Research and Development Group, and is used in conformance with the Group's licence (https://www.edrdg.org/edrdg/licence.html). JSON conversion by jmdict-simplified (https://github.com/scriptin/jmdict-simplified)."
    },
    {
      "id": "kanjivg",
      "name": "KanjiVG",
      "version": "r20260714",
      "url": "https://kanjivg.tagaini.net",
      "license": "CC-BY-SA-3.0",
      "licenseUrl": "https://creativecommons.org/licenses/by-sa/3.0/",
      "attribution": "Stroke data from KanjiVG, copyright Ulrich Apel (https://kanjivg.tagaini.net), under CC BY-SA 3.0. Changed: the strokes and their groups are stored without their stroke types and numbers, and a page draws a character's parts moved apart from where they sit in it."
    },
    {
      "id": "jmdict",
      "name": "JMdict",
      "version": "2026-11-30",
      "url": "https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project",
      "license": "CC-BY-SA-4.0",
      "licenseUrl": "https://www.edrdg.org/edrdg/licence.html",
      "attribution": "This dataset uses the JMdict dictionary files. These files are the property of the Electronic Dictionary Research and Development Group, and are used in conformance with the Group's licence (https://www.edrdg.org/edrdg/licence.html). JSON conversion by jmdict-simplified (https://github.com/scriptin/jmdict-simplified)."
    },
    {
      "id": "wordfreq",
      "name": "wordfreq",
      "version": "3.2",
      "url": "https://github.com/rspeer/wordfreq",
      "license": "CC-BY-SA-4.0",
      "licenseUrl": "https://github.com/rspeer/wordfreq/blob/v3.2/NOTICE.md",
      "attribution": "Word frequencies from wordfreq by Robyn Speer (https://github.com/rspeer/wordfreq), under CC BY-SA 4.0, including data from OPUS OpenSubtitles 2018 (http://www.opensubtitles.org/). Speer, R. (2022). rspeer/wordfreq: v3.0 (v3.0.2). Zenodo. https://doi.org/10.5281/zenodo.7199437"
    }
  ]
});

// GET https://jargon.io/api/entry/jmdict/1358280?senseSize=50&size=50. Fields used by the component stories.
export const wordSenses = trimmed<EntrySense[]>([
  {
    "partsOfSpeech": [
      {
        "code": "v1",
        "description": "Ichidan verb"
      },
      {
        "code": "vt",
        "description": "transitive verb"
      }
    ],
    "tags": [],
    "glosses": [
      {
        "text": "to eat",
        "language": "en"
      }
    ],
    "forms": [],
    "readings": []
  },
  {
    "partsOfSpeech": [
      {
        "code": "v1",
        "description": "Ichidan verb"
      },
      {
        "code": "vt",
        "description": "transitive verb"
      }
    ],
    "tags": [],
    "glosses": [
      {
        "text": "to live on (e.g. a salary)",
        "language": "en"
      },
      {
        "text": "to live off",
        "language": "en"
      },
      {
        "text": "to subsist on",
        "language": "en"
      }
    ],
    "forms": [],
    "readings": []
  }
]);

// GET https://jargon.io/api/entry/jmdict/1358280?senseSize=50&size=50. Fields used by the component stories.
export const wordForms = trimmed<EntryForm[]>([
  {
    "text": "食べる",
    "script": "Jpan",
    "tags": [],
    "characters": [
      "食"
    ]
  },
  {
    "text": "喰べる",
    "script": "Jpan",
    "tags": [
      {
        "code": "sK",
        "description": "search-only kanji form"
      }
    ],
    "characters": [
      "喰"
    ]
  },
  {
    "text": "たべる",
    "script": "Hira",
    "tags": [],
    "characters": []
  }
]);

// GET https://jargon.io/api/entry/jmdict/1589350. Fields used by the component stories.
export const frequency = trimmed<FrequencyRank>({
  "value": 5.86,
  "rank": 211,
  "total": 65730,
  "distribution": {
    "density": [
      0.777,
      0.0581,
      0.0327,
      0.0223,
      0.0162,
      0.0126,
      0.0101,
      0.00826,
      0.00692,
      0.00592,
      0.005,
      0.00431,
      0.00374,
      0.00326,
      0.00287,
      0.00254,
      0.00226,
      0.00203,
      0.00183,
      0.00165,
      0.0015,
      0.00135,
      0.00124,
      0.00114,
      0.00104,
      0.00096,
      0.000882,
      0.000815,
      0.000752,
      0.0007,
      0.000646,
      0.0006,
      0.000557,
      0.000518,
      0.000483,
      0.00045,
      0.00042,
      0.000393,
      0.000366,
      0.000343,
      0.00032,
      0.0003,
      0.000281,
      0.000263,
      0.000248,
      0.000231,
      0.000216,
      0.000203,
      0.000191,
      0.000179,
      0.000168,
      0.000157,
      0.000148,
      0.000138,
      0.00013,
      0.000122,
      0.000114,
      0.000106,
      0.0000997,
      0.0000935,
      0.0000873,
      0.0000819,
      0.0000769,
      0.000072,
      0.0000672,
      0.0000629,
      0.0000588,
      0.000055,
      0.0000514,
      0.000048,
      0.0000446,
      0.0000416,
      0.0000387,
      0.000036,
      0.0000335,
      0.0000311,
      0.0000289,
      0.0000268,
      0.0000248,
      0.000023,
      0.0000215,
      0.00002,
      0.0000185,
      0.0000172,
      0.000016,
      0.0000148,
      0.0000137,
      0.0000127,
      0.0000118,
      0.0000108,
      0.00001,
      0.00000926,
      0.00000855,
      0.0000079,
      0.00000726,
      0.00000668,
      0.00000615,
      0.00000564,
      0.00000514,
      0.00000472
    ],
    "levels": [
      0.0378,
      0.135,
      0.3334,
      0.6054
    ]
  }
});

// GET https://jargon.io/api/sentence/xm3600/f1d6623ea05f855e/ja/0. Fields used by the component stories.
export const picture = trimmed<SentencePicture>({
  "url": "https://c2.staticflickr.com/5/4152/5053728487_f5ca3ca6ab_z.jpg",
  "width": 640,
  "height": 360,
  "mediaId": 1,
  "page": "https://www.flickr.com/photos/robinjakobsson/5053728487",
  "author": "Robin Jakobsson",
  "authorUrl": "https://www.flickr.com/people/robinjakobsson/",
  "title": "Merán",
  "changed": "resized",
  "license": "CC-BY-2.0"
});
