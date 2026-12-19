import europe from '../../../server/database/classes/europe.json' with { type: 'json' };

/**
 * A tiny ONNX model standing in for the real identification models (100+ MB): whatever the image, it gives a high
 * logit to one species and zero to every other one. It still reads its input, so that it has the shape the
 * application expects (`image`, `[1, 3, H, W]` → `output`, `[1, classes]`).
 *
 * Written by hand in protobuf: only the few fields of `onnx.proto` the runtime needs.
 */

// Protobuf wire format.
const varint = (value: number) => {
  const bytes: number[] = [];
  let rest = value;
  do {
    let byte = rest % 128;
    rest = Math.floor(rest / 128);
    if (rest > 0) byte |= 0x80;
    bytes.push(byte);
  } while (rest > 0);
  return Buffer.from(bytes);
};
const int = (field: number, value: number) => Buffer.concat([varint(field << 3), varint(value)]);
const bytes = (field: number, value: Buffer | string) => {
  const data = typeof value === 'string' ? Buffer.from(value) : value;
  return Buffer.concat([varint((field << 3) | 2), varint(data.length), data]);
};
const message = (field: number, ...parts: Buffer[]) => bytes(field, Buffer.concat(parts));

const FLOAT = 1;
const ATTRIBUTE_INT = 2;

// TensorProto: dims = 1, data_type = 2, name = 8, raw_data = 9.
const tensor = (field: number, name: string, dims: number[], values: number[]) => {
  const raw = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => raw.writeFloatLE(value, index * 4));
  return message(field, ...dims.map(dim => int(1, dim)), int(2, FLOAT), bytes(8, name), bytes(9, raw));
};

// ValueInfoProto (name = 1, type = 2) → TypeProto.tensor_type = 1 → elem_type = 1, shape = 2 → dim = 1 →
// dim_value = 1 or dim_param = 2.
const valueInfo = (field: number, name: string, dims: (number | string)[]) =>
  message(
    field,
    bytes(1, name),
    message(
      2,
      message(
        1,
        int(1, FLOAT),
        message(2, ...dims.map(dim => message(1, typeof dim === 'number' ? int(1, dim) : bytes(2, dim)))),
      ),
    ),
  );

// NodeProto: input = 1, output = 2, name = 3, op_type = 4, attribute = 5 (name = 1, i = 3, type = 20).
const node = (name: string, op: string, inputs: string[], output: string, attributes: Record<string, number> = {}) =>
  message(
    1,
    ...inputs.map(input => bytes(1, input)),
    bytes(2, output),
    bytes(3, name),
    bytes(4, op),
    ...Object.entries(attributes).map(([key, value]) =>
      message(5, bytes(1, key), int(3, value), int(20, ATTRIBUTE_INT)),
    ),
  );

/** The European models' class for an English species name. */
export const classIndex = (englishName: string) => {
  const index = europe.findIndex(entry => entry.species === englishName);
  if (index < 0) throw new Error(`Unknown species: ${englishName}`);
  return index;
};

/** An ONNX model that always recognizes `englishName`, with a probability of about 97 %. */
export const stubModel = (englishName: string) => {
  const logits = europe.map((_, index) => (index === classIndex(englishName) ? 10 : 0));

  // output = mean(image) × 0 + logits
  const graph = Buffer.concat([
    node('mean', 'ReduceMean', ['image'], 'mean', { keepdims: 0 }),
    node('silence', 'Mul', ['mean', 'zero'], 'silent'),
    node('logits', 'Add', ['silent', 'logits'], 'output'),
    bytes(2, 'oizo-stub'),
    tensor(5, 'zero', [], [0]),
    tensor(5, 'logits', [1, europe.length], logits),
    valueInfo(11, 'image', [1, 3, 'height', 'width']),
    valueInfo(12, 'output', [1, europe.length]),
  ]);

  // ModelProto: ir_version = 1, producer_name = 2, graph = 7, opset_import = 8 (version = 2).
  return Buffer.concat([int(1, 8), bytes(2, 'oizo-e2e'), bytes(7, graph), message(8, int(2, 13))]);
};
