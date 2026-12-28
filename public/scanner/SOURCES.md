# Scanner models and sample images

| Asset | Source | SHA-256 |
| --- | --- | --- |
| `eng.traineddata.gz` | [Tesseract.js English best-int, package 1.0.0](https://www.npmjs.com/package/@tesseract.js-data/eng/v/1.0.0), path `4.0.0_best_int/eng.traineddata.gz` | `45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91` |
| `efficientdet-lite0-int8.tflite` | [Google MediaPipe EfficientDet-Lite0 int8, release 1](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite). [Supported model information](https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector#models) | `0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb` |

The upstream Tesseract trained data uses the [Apache 2.0 license](LICENSE-APACHE-2.0.txt).

The sample photos were made with the built-in ImageGen tool and encoded as JPEGs for this synthetic scenario. No photo depicts a real GroundControl site. The three sign cards are drawn in code. The evaluation applies a fixed 9 px blur and fixed brightness and contrast changes to the elevator photo.

## Final image prompts

### samples/elevator.jpg

Use case: photorealistic-natural. Asset type: synthetic sample photograph for a browser OCR test in an indoor navigation simulator. A landscape, straightforward phone photograph of sealed stainless steel elevator doors in a shopping mall. In the central third, tape a large clean white paper notice at eye height. The notice has exactly two lines of high-contrast, heavy, uppercase black sans-serif typography. First line verbatim: WEST ELEVATOR. Second line verbatim: OUT OF SERVICE. Keep the entire sheet clearly in frame, centered, about 50 percent of the picture width, front facing with minimal perspective. Realistic brushed steel and soft even ambient lighting. No people, no brand, no other signs and no watermark.

### samples/chair.jpg

Use case: photorealistic-natural. Asset type: synthetic test photograph for a local object detector. A candid landscape mobile-phone photo at eye level inside a modern shopping mall passage. One conspicuous red upholstered armchair with black legs sits across the center of the tiled corridor, fully in frame, taking up about one third of image height. The corridor continues visibly behind it. Plain grey walls, soft diffuse mall lighting. No people, letters, signage, logos or watermark. Make this look like an ordinary documentary photo a visitor could take, with the chair clearly identifiable.

### samples/ambiguous.jpg

Use case: photorealistic-natural. Asset type: synthetic browser scanner evaluation sample. Landscape phone photograph of a quiet shopping mall seating alcove next to an open tile corridor. In the near side of the frame a simple red armchair is fully visible, placed close against the wall beside the corridor in its normal seating position. The walkway continues behind, and the seating alcove framing does not establish whether every mobility profile can pass. A crisp paper sign on the wall above the chair reads 'MAINTENANCE OFFICE' on one line, with no other legible words. Realistic neutral indoor light. No people, logos or watermark.
