import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  const project = 'demo-aiwarroom';
  await Firebase.initializeApp(
    options: const FirebaseOptions(
      apiKey: 'demo-api-key',
      appId: '1:1234567890:web:1234567890',
      messagingSenderId: '1234567890',
      projectId: project,
    ),
  );
  const host = '127.0.0.1';
  await FirebaseAuth.instance.useAuthEmulator(host, 9099);
  FirebaseFirestore.instance.useFirestoreEmulator(host, 8080);
  FirebaseFunctions.instance.useFunctionsEmulator(host, 5001);
  runApp(const WarRoom());
}

class WarRoom extends StatelessWidget {
  const WarRoom({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'AI War Room',
    theme: ThemeData(
      colorScheme: ColorScheme.fromSeed(
        seedColor: const Color(0xffad8cff),
        brightness: Brightness.dark,
      ),
    ),
    home: const RoomScreen(),
  );
}

class RoomScreen extends StatefulWidget {
  const RoomScreen({super.key});
  @override
  State<RoomScreen> createState() => _RoomScreenState();
}

class _RoomScreenState extends State<RoomScreen> {
  late final Future<UserCredential> _login;
  bool _running = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _login = FirebaseAuth.instance.signInAnonymously();
  }

  Future<void> _ping() async {
    setState(() {
      _running = true;
      _error = null;
    });
    try {
      await FirebaseFunctions.instance.httpsCallable('startPing').call();
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Não deu pra iniciar. Confira os emuladores.');
      }
    } finally {
      if (mounted) setState(() => _running = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('AI War Room')),
    body: Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 680),
        child: FutureBuilder<UserCredential>(
          future: _login,
          builder: (context, login) {
            if (login.hasError) {
              return const Text(
                'Não deu pra conectar ao emulador de autenticação.',
              );
            }
            final uid = login.data?.user?.uid;
            if (uid == null) return const CircularProgressIndicator();
            final room = FirebaseFirestore.instance
                .collection('rooms')
                .doc(uid);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(
                    'Sala privada • Agentes simulados • Emulador local',
                  ),
                ),
                Expanded(
                  child: StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
                    stream: room.snapshots(),
                    builder: (context, snapshot) {
                      if (snapshot.hasError) {
                        return const Center(child: Text('Erro ao ler a sala.'));
                      }
                      final data = snapshot.data?.data();
                      if (data == null) {
                        return const Center(
                          child: Text('Inicie um ping pra testar a sala.'),
                        );
                      }
                      final messages =
                          (data['messages'] as List<dynamic>? ?? []);
                      return ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          for (final message in messages)
                            ListTile(
                              title: Text('${message['from']} · simulação'),
                              subtitle: Text('${message['text']}'),
                            ),
                          Text('Estado: ${data['status']}'),
                        ],
                      );
                    },
                  ),
                ),
                if (_error != null) Text(_error!),
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: FilledButton(
                    onPressed: _running ? null : _ping,
                    child: Text(
                      _running ? 'Iniciando…' : 'Iniciar ping de teste',
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    ),
  );
}
