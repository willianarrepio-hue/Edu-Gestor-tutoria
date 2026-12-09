# ADENDO / EXTENSÃO DE FUNCIONALIDADE (Interface da Ficha Individual)

## Alerta de Próxima Consulta (Pop-up/Banner na Ficha)
Na 'Tela de Perfil (Detalhes)' de cada estudante (vinculada à Tabela 1), o aplicativo deve executar uma verificação automática na Tabela 4 (Agenda de Atendimentos).

### Lógica do Alerta
O sistema deve buscar o agendamento mais próximo no futuro para o aluno em visualização (onde o Status da Sessão seja igual a 'Agendado' ou 'Reagendado' e a data seja igual ou posterior ao dia de hoje).

### Comportamento Visual (UX)
Assim que o professor ou o aluno abrir a ficha individual do tutorado, essa data e hora devem aparecer imediatamente em destaque no topo da tela na forma de um Pop-up de Notificação, Banner de Alerta Colorido ou Card Flutuante.

### Objetivo
Garantir que a próxima data de atendimento seja a primeira informação visualizada ao entrar no perfil do aluno, mantendo tutor e tutorado em constante estado de atenção sobre o compromisso agendado, sem que precisem navegar até a aba geral de calendário para descobrir a data.

💡 **Como isso funciona na prática do App:**
Quando você (ou o aluno) entrar no perfil do tutorado, antes mesmo de carregar os sonhos ou as notas, o aplicativo exibe um aviso no topo da tela informando o compromisso agendado.
