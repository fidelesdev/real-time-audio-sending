import 'package:socket_io_client/socket_io_client.dart' as io;

Future<Map<String, dynamic>> emitExpectOk(
  io.Socket socket,
  String event,
  Map<String, dynamic> payload,
) async {
  final dynamic raw = await socket.emitWithAckAsync(event, payload);
  if (raw is! Map) {
    throw StateError('Resposta inválida para $event');
  }
  final Map<String, dynamic> map = Map<String, dynamic>.from(raw);
  final dynamic ok = map['ok'];
  if (ok == false) {
    final Object message = map['error'] ?? event;
    throw StateError(message.toString());
  }
  return map;
}
